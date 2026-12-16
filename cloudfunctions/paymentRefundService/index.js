const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const { invokeGateway } = require('./gatewayCore');
const {
  sendNotificationOnce,
  createPaymentOrderForAppointment,
  applyRefundGatewayResult,
  callGatewayAndHandleRefund,
  executeInitiateRefund
} = require('./payCore');
const {
  COLLECTIONS,
  getStatusCn,
  encryptText,
  verifyPayloadSignature,
  genBizNo,
  roundMoney,
  ok,
  fail
} = require('./common');

async function getAccountIdIfNeeded(openid) {
  if (!openid) return null;
  const authRes = await db.collection(COLLECTIONS.USER_AUTH)
    .where({ auth_provider: 'wechat', auth_type: 'oauth', auth_identifier: openid, auth_status: 'active' })
    .limit(1)
    .get();
  return (authRes.data && authRes.data[0] && authRes.data[0].user_id) || null;
}

async function driveHisConfirmAfterPayment(orderDoc, payDoc) {
  const nowIso = new Date().toISOString();
  if (['booked', 'checked_in', 'in_consultation', 'completed'].includes(orderDoc.appointment_status)) {
    return { order: orderDoc, already_confirmed: true };
  }

  const confirmRequestNo = orderDoc.confirm_request_no || genBizNo('CFM');
  // 原子 CAS 抢占确认资格：避免与超时关单并发覆盖
  const cfmClaim = await db.collection(COLLECTIONS.APPOINTMENT)
    .where({ _id: orderDoc._id, appointment_status: _.in(['pending_payment', 'payment_checking', 'confirming']) })
    .update({
      data: {
        appointment_status: 'confirming',
        confirm_request_no: confirmRequestNo,
        updated_at: nowIso
      }
    });
  if (!cfmClaim.stats || cfmClaim.stats.updated === 0) {
    const freshOrder = (await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).get()).data || orderDoc;
    if (['booked', 'checked_in', 'in_consultation', 'completed'].includes(freshOrder.appointment_status)) {
      return { order: freshOrder, already_confirmed: true };
    }
  }
  orderDoc.appointment_status = 'confirming';
  orderDoc.confirm_request_no = confirmRequestNo;

  const hisCall = await invokeGateway(db, 'hisConfirmRegistration', {
    hospital_id: orderDoc.hospital_id,
    schedule_id: orderDoc.schedule_id,
    order_no: orderDoc.order_no,
    confirm_request_no: confirmRequestNo,
    lock_request_no: orderDoc.lock_request_no,
    his_lock_token: orderDoc.his_lock_token
  });
  const hisData = (hisCall && hisCall.data) || { status: 'failed', reason: '医院挂号系统暂时无响应。' };

  if (hisData.status === 'booked') {
    const encryptedCred = encryptText(hisData.credential_payload || '');
    const patch = {
      appointment_status: 'booked',
      his_registration_id: hisData.his_registration_id,
      sequence_no: hisData.sequence_no,
      expected_time: hisData.expected_time,
      confirmed_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      lock_status: '已确认',
      credential_ciphertext: encryptedCred,
      credential_valid_until: orderDoc.visit_end_at
    };
    await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({ data: patch });

    await sendNotificationOnce(
      db,
      orderDoc.order_no,
      '预约成功',
      `BOOKED_${orderDoc.order_no}`,
      `支付成功，医院已确认您的挂号！订单 ${orderDoc.order_no}，就诊日期 ${orderDoc.appointment_date}，序号 ${hisData.sequence_no}，取号密码 ${hisData.pickup_code}。`,
      `【挂号成功通知】您的订单 ${orderDoc.order_no} 已确认挂号，就诊日 ${orderDoc.appointment_date}，序号 ${hisData.sequence_no}，取号密码 ${hisData.pickup_code}，请携带有效实名证件提前30分钟到院。`
    );

    return { order: { ...orderDoc, ...patch }, refund_order: null };
  }

  if (hisData.status === 'unknown') {
    return {
      order: orderDoc,
      pending_reason: hisData.reason || '已收到您的付款，医院正在确认挂号中，请稍后刷新查看电子凭证。'
    };
  }

  // 已付款但医院明确挂号失败 -> 自动发起全额异常退款
  const failPatch = {
    appointment_status: 'booking_failed',
    lock_status: '已释放',
    cancel_reason: hisData.reason || '很抱歉，医院未能确认本次挂号。',
    refundable_amount: roundMoney(payDoc.paid_amount),
    updated_at: new Date().toISOString()
  };
  await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({ data: failPatch });
  const failedOrder = { ...orderDoc, ...failPatch };

  await sendNotificationOnce(
    db,
    orderDoc.order_no,
    '预约失败',
    `FAILED_${orderDoc.order_no}`,
    `订单 ${orderDoc.order_no} 已支付 ¥${Number(payDoc.paid_amount).toFixed(2)}，但医院未能确认挂号，系统已自动为您发起全额原路退款，请留意到账通知。`
  );

  const refRes = await executeInitiateRefund(db, {
    order_no: orderDoc.order_no,
    payment_request_no: payDoc.payment_request_no,
    refund_reason: 'booking_failed',
    amount: roundMoney(payDoc.paid_amount)
  });

  return {
    order: failedOrder,
    refund_result: refRes,
    refund_order: refRes && refRes.data && refRes.data.refund_order
  };
}

async function verifyAndApplyPaidCallback(payDoc, orderDoc, cb) {
  if (!cb || !verifyPayloadSignature(cb, cb.signature)) {
    return fail('支付结果安全校验未通过，为保障您的资金安全已暂缓处理，请稍后刷新订单查看。', 403);
  }
  if (cb.payment_request_no !== payDoc.payment_request_no || cb.order_no !== orderDoc.order_no) {
    return fail('支付单号核对不一致，请刷新页面后重试。', 400);
  }
  if (cb.currency !== payDoc.currency || roundMoney(cb.paid_amount) !== roundMoney(payDoc.amount)) {
    return fail(`实付金额（¥${cb.paid_amount}）与应付金额（¥${payDoc.amount}）不一致，请联系客服核实。`, 400);
  }

  const nowIso = new Date().toISOString();
  if (payDoc.payment_status !== 'paid') {
    await db.collection(COLLECTIONS.PAYMENT_ORDER)
      .where({ _id: payDoc._id, payment_status: _.in(['pending', 'unknown']) })
      .update({
        data: {
          provider_payment_no: cb.provider_payment_no,
          paid_amount: roundMoney(cb.paid_amount),
          payment_status: 'paid',
          paid_at: cb.platform_time || nowIso,
          updated_at: nowIso,
          payment_method: cb.payment_method || 'balance'
        }
      });
  }
  const updatedPay = {
    ...payDoc,
    provider_payment_no: cb.provider_payment_no,
    paid_amount: roundMoney(cb.paid_amount),
    payment_status: 'paid',
    paid_at: cb.platform_time || nowIso,
    updated_at: nowIso,
    payment_method: cb.payment_method || 'balance'
  };

  const confirmOutcome = await driveHisConfirmAfterPayment(orderDoc, updatedPay);
  const finalMsg = confirmOutcome.order.appointment_status === 'booked'
    ? '支付成功，医院已确认您的挂号，电子凭证已生成！'
    : (confirmOutcome.pending_reason || '已收到您的付款，医院未能确认挂号，系统已自动为您发起全额退款。');
  return ok({
    payment_order: updatedPay,
    ...confirmOutcome
  }, finalMsg);
}

exports.main = async (event) => {
  try {
    const wxContext = cloud.getWXContext();
    const openid = wxContext.OPENID || (event && event._testOpenid) || null;
    const { action, payload = {} } = event || {};
    const userId = await getAccountIdIfNeeded(openid);

    if (action === 'createPaymentOrder') {
      const { order_no } = payload;
      const oRes = await db.collection(COLLECTIONS.APPOINTMENT).where({ order_no }).limit(1).get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到对应的预约订单。');
      const orderDoc = oRes.data[0];
      if (userId && orderDoc.user_id !== userId) return fail('您无权操作他人订单。', 403);
      if (orderDoc.appointment_status !== 'pending_payment') {
        return fail(`该订单当前状态为「${getStatusCn(orderDoc.appointment_status)}」，暂不可发起支付。`);
      }
      return await createPaymentOrderForAppointment(db, orderDoc);
    }

    if (action === 'submitMockPay') {
      const { order_no, payment_request_no, payment_method = 'balance' } = payload;
      const oRes = await db.collection(COLLECTIONS.APPOINTMENT).where({ order_no }).limit(1).get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到该预约订单。');
      const orderDoc = oRes.data[0];
      if (userId && orderDoc.user_id !== userId) return fail('您无权支付他人订单。', 403);
      if (!['pending_payment', 'payment_checking'].includes(orderDoc.appointment_status)) {
        return fail(`该订单当前为「${getStatusCn(orderDoc.appointment_status)}」，无需或暂不可支付。`);
      }

      const pRes = await db.collection(COLLECTIONS.PAYMENT_ORDER)
        .where(payment_request_no ? { payment_request_no, order_no } : { order_no })
        .orderBy('created_at', 'desc')
        .limit(1)
        .get();
      if (!pRes.data || pRes.data.length === 0) return fail('未找到待支付流水，请刷新页面后重试。');
      const payDoc = pRes.data[0];
      if (payDoc.payment_status === 'paid') {
        const res = await driveHisConfirmAfterPayment(orderDoc, payDoc);
        return ok({ payment_order: payDoc, ...res }, '您已完成付款，正在为您同步挂号结果。');
      }

      const gw = await invokeGateway(db, 'paySimulatePay', {
        payment_request_no: payDoc.payment_request_no,
        payment_method
      });
      if (!gw || gw.code !== 0) {
        return fail((gw && gw.message) || '支付未能完成，请稍后重试。');
      }
      const resData = gw.data;

      if (resData.delivery_mode === 'unknown') {
        await db.collection(COLLECTIONS.PAYMENT_ORDER).doc(payDoc._id).update({
          data: { payment_status: 'unknown', updated_at: new Date().toISOString() }
        });
        return ok({
          payment_order: { ...payDoc, payment_status: 'unknown' },
          order: orderDoc,
          pending_reason: resData.reason
        }, resData.reason);
      }

      return await verifyAndApplyPaidCallback(payDoc, orderDoc, resData.callback);
    }

    if (action === 'checkPaymentStatus' || action === 'triggerDeadlineCheck') {
      const { order_no } = payload;
      const isDeadlineCheck = action === 'triggerDeadlineCheck' || Boolean(payload.is_deadline_check);

      const oRes = await db.collection(COLLECTIONS.APPOINTMENT).where({ order_no }).limit(1).get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到该预约订单。');
      const orderDoc = oRes.data[0];
      if (userId && orderDoc.user_id !== userId) return fail('您无权查看他人订单。', 403);

      const pRes = await db.collection(COLLECTIONS.PAYMENT_ORDER)
        .where({ order_no })
        .orderBy('created_at', 'desc')
        .limit(1)
        .get();
      if (!pRes.data || pRes.data.length === 0) return fail('暂未查询到该订单的支付记录。');
      const payDoc = pRes.data[0];

      if (isDeadlineCheck && orderDoc.appointment_status === 'pending_payment') {
        await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({
          data: { appointment_status: 'payment_checking', updated_at: new Date().toISOString() }
        });
        orderDoc.appointment_status = 'payment_checking';
      }

      const gw = await invokeGateway(db, 'payQueryOrder', {
        payment_request_no: payDoc.payment_request_no,
        is_deadline_check: isDeadlineCheck
      });
      const resData = gw && gw.data;
      if (!resData) return fail('支付结果查询暂时无响应，请稍后再试。');

      if (resData.status === 'paid') {
        return await verifyAndApplyPaidCallback(payDoc, orderDoc, resData.callback);
      }

      if (resData.status === 'unknown') {
        await db.collection(COLLECTIONS.PAYMENT_ORDER).doc(payDoc._id).update({
          data: { payment_status: 'unknown', updated_at: new Date().toISOString() }
        });
        return ok({
          order: orderDoc,
          payment_order: { ...payDoc, payment_status: 'unknown' },
          pending_reason: resData.reason
        }, resData.reason || '银行正在核对您的支付结果，请稍后刷新查看。');
      }

      if (isDeadlineCheck || orderDoc.appointment_status === 'payment_checking') {
        const closeGw = await invokeGateway(db, 'payCloseOrder', { payment_request_no: payDoc.payment_request_no });
        if (closeGw && closeGw.data && closeGw.data.status === 'already_paid') {
          return fail('系统检测到您刚完成付款，已保留订单，请点击刷新支付结果。');
        }

        const releaseRequestNo = genBizNo('REL');
        if (orderDoc.lock_request_no) {
          await invokeGateway(db, 'hisReleaseSlot', {
            lock_request_no: orderDoc.lock_request_no,
            release_request_no: releaseRequestNo
          });
        }

        const nowIso = new Date().toISOString();
        const closeOrderClaim = await db.collection(COLLECTIONS.APPOINTMENT)
          .where({ _id: orderDoc._id, appointment_status: _.in(['pending_payment', 'payment_checking']) })
          .update({
            data: {
              appointment_status: 'closed',
              lock_status: '已释放',
              release_request_no: releaseRequestNo,
              cancel_reason: '超过支付时限未完成付款，系统已自动关闭订单并释放号源。',
              updated_at: nowIso
            }
          });
        if (!closeOrderClaim.stats || closeOrderClaim.stats.updated === 0) {
          return fail('订单状态已更新，请刷新订单详情查看最新结果。');
        }
        await Promise.all([
          db.collection(COLLECTIONS.PAYMENT_ORDER)
            .where({ _id: payDoc._id, payment_status: _.in(['pending', 'unknown']) })
            .update({ data: { payment_status: 'closed', updated_at: nowIso } }),
          sendNotificationOnce(
            db,
            orderDoc.order_no,
            '订单关闭',
            `CLOSED_${orderDoc.order_no}`,
            `订单 ${orderDoc.order_no} 超时未付款，经核实后已自动关闭并释放号源，如需就诊请重新预约。`
          )
        ]);

        return ok({
          order: { ...orderDoc, appointment_status: 'closed', lock_status: '已释放' },
          payment_order: { ...payDoc, payment_status: 'closed' }
        }, '经核对未收到付款，订单已自动关闭并释放锁定号源。');
      }

      return ok({ order: orderDoc, payment_order: payDoc }, '订单目前尚未付款，请在截止时间前完成支付。');
    }

    if (action === 'initiateRefund') {
      return await executeInitiateRefund(db, payload);
    }

    if (action === 'retryOrQueryRefund') {
      const { refund_request_no } = payload;
      const rRes = await db.collection(COLLECTIONS.REFUND_ORDER).where({ refund_request_no }).limit(1).get();
      if (!rRes.data || rRes.data.length === 0) return fail('未找到该笔退款记录。');
      const refundDoc = rRes.data[0];

      const pRes = await db.collection(COLLECTIONS.PAYMENT_ORDER)
        .where({ payment_request_no: refundDoc.payment_request_no })
        .limit(1)
        .get();
      if (!pRes.data || pRes.data.length === 0) return fail('未找到原支付记录。');
      const payDoc = pRes.data[0];

      const oRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ order_no: payDoc.order_no })
        .limit(1)
        .get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到关联预约订单。');
      const orderDoc = oRes.data[0];
      if (userId && orderDoc.user_id !== userId) return fail('您无权操作他人退款。', 403);

      if (refundDoc.refund_status === 'succeeded') {
        return ok({ refund_order: refundDoc }, '该笔退款已成功原路退回，请注意查收账单。');
      }

      const qCall = await invokeGateway(db, 'refundQuery', { refund_request_no });
      const qData = qCall && qCall.data;
      if (qData && qData.status === 'succeeded') {
        return await applyRefundGatewayResult(db, refundDoc, payDoc, orderDoc, qData);
      }

      if (refundDoc.refund_status === 'processing' && qData && qData.status === 'processing') {
        return ok({ refund_order: refundDoc }, '银行仍在原路退回处理中，请稍后再查看。');
      }

      return await callGatewayAndHandleRefund(db, refundDoc, payDoc, orderDoc);
    }

    // ==================== 6. 查询当前账户全部支付与退款流水（覆盖 3.4 / 5.4） ====================
    if (action === 'listTransactions') {
      if (!userId) return ok({ list: [], summary: { totalPaid: 0, totalRefunded: 0 } });
      const _ = db.command;
      const myOrdersRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ user_id: userId })
        .orderBy('created_at', 'desc')
        .limit(100)
        .get();
      const orders = myOrdersRes.data || [];
      if (orders.length === 0) return ok({ list: [], summary: { totalPaid: 0, totalRefunded: 0 } });

      const orderNos = orders.map(o => o.order_no);
      const [payRes, hospRes] = await Promise.all([
        db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no: _.in(orderNos) }).orderBy('created_at', 'desc').limit(200).get(),
        db.collection(COLLECTIONS.HOSPITAL).limit(100).get()
      ]);
      const payments = payRes.data || [];
      const payReqNos = payments.map(p => p.payment_request_no);
      const refRes = payReqNos.length > 0
        ? await db.collection(COLLECTIONS.REFUND_ORDER).where({ payment_request_no: _.in(payReqNos) }).orderBy('created_at', 'desc').limit(200).get()
        : { data: [] };
      const refunds = refRes.data || [];

      const orderMap = {};
      orders.forEach(o => { orderMap[o.order_no] = o; });
      const hospMap = {};
      (hospRes.data || []).forEach(h => { hospMap[h.hospital_id] = h.hospital_name; });
      const payToOrder = {};
      payments.forEach(p => { payToOrder[p.payment_request_no] = p.order_no; });

      const items = [];
      let totalPaid = 0;
      let totalRefunded = 0;

      for (const p of payments) {
        const ord = orderMap[p.order_no] || {};
        if (p.payment_status === 'paid') totalPaid = roundMoney(totalPaid + Number(p.paid_amount || p.amount || 0));
        items.push({
          txn_kind: 'payment',
          biz_no: p.payment_request_no,
          provider_no: p.provider_payment_no,
          order_no: p.order_no,
          hospital_name: hospMap[ord.hospital_id] || '',
          appointment_date: ord.appointment_date || '',
          amount: p.paid_amount || p.amount,
          status: p.payment_status,
          time: p.paid_at || p.created_at,
          subtitle: p.payment_method === 'bank_card' ? '储蓄卡快捷支付' : (p.payment_method === 'balance' ? '零钱余额支付' : '在线支付')
        });
      }

      for (const r of refunds) {
        const orderNo = payToOrder[r.payment_request_no] || '';
        const ord = orderMap[orderNo] || {};
        if (r.refund_status === 'succeeded') totalRefunded = roundMoney(totalRefunded + Number(r.amount || 0));
        items.push({
          txn_kind: 'refund',
          biz_no: r.refund_request_no,
          provider_no: r.provider_refund_no,
          order_no: orderNo,
          hospital_name: hospMap[ord.hospital_id] || '',
          appointment_date: ord.appointment_date || '',
          amount: r.amount,
          status: r.refund_status,
          time: r.completed_at || r.created_at,
          subtitle: r.refund_reason === 'booking_failed' ? '挂号失败自动退款' : '取消预约原路退款'
        });
      }

      items.sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));
      return ok({
        list: items,
        summary: { totalPaid, totalRefunded }
      });
    }

    return fail('暂不支持该操作，请稍后再试。');
  } catch (err) {
    console.error('paymentRefundService error:', err);
    return fail('支付或退款处理遇到一点小问题，请稍后刷新订单查看。', 500);
  }
};
