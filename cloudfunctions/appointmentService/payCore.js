// 支付单创建与退款核心逻辑（供 appointmentService 与 paymentRefundService 同进程复用，避免嵌套云函数冷启动超时）
const { invokeGateway } = require('./gatewayCore');
const {
  COLLECTIONS,
  verifyPayloadSignature,
  genBigIntId,
  genBizNo,
  roundMoney,
  ok,
  fail
} = require('./common');

async function sendNotificationOnce(db, orderNo, eventType, eventKey, inAppContent, smsContent) {
  const nowIso = new Date().toISOString();
  const list = [
    { channel: 'in_app', content: inAppContent },
    { channel: 'sms', content: smsContent || inAppContent }
  ];
  for (const item of list) {
    const ntfId = `NTF_${orderNo}_${eventKey}_${item.channel}`.slice(0, 120);
    try {
      await db.collection(COLLECTIONS.NOTIFICATION).add({
        data: {
          _id: ntfId,
          notification_id: genBigIntId(),
          order_no: orderNo,
          event_type: eventType,
          channel: item.channel,
          content: item.content,
          delivery_status: 'sent',
          created_at: nowIso,
          sent_at: nowIso,
          read_at: null,
          event_key: eventKey
        }
      });
    } catch (dupErr) {
      // 确定性主键冲突说明已并发发送过相同通知，直接幂等跳过
    }
  }
}

async function createPaymentOrderForAppointment(db, orderDoc) {
  const order_no = orderDoc.order_no;
  const existPays = (await db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no }).get()).data || [];
  const paidOne = existPays.find(p => p.payment_status === 'paid');
  if (paidOne) return fail('该订单已完成支付，无需重复付款。');

  const pendingOne = existPays.find(p => p.payment_status === 'pending' || p.payment_status === 'unknown');
  if (pendingOne) {
    const gw = await invokeGateway(db, 'payCreateOrder', {
      payment_request_no: pendingOne.payment_request_no,
      order_no,
      amount: pendingOne.amount,
      currency: pendingOne.currency,
      payment_deadline_at: orderDoc.payment_deadline_at
    });
    return ok({
      payment_order: pendingOne,
      pay_params: gw && gw.data && gw.data.pay_params,
      idempotent: true
    }, '已为您恢复待支付订单，请及时付款。');
  }

  const nowIso = new Date().toISOString();
  const paymentRequestNo = genBizNo('PAY');
  const payDocId = `PAY_${order_no}`;
  const newPay = {
    _id: payDocId,
    payment_request_no: paymentRequestNo,
    order_no,
    payment_provider: 'wechat_pay',
    provider_payment_no: null,
    amount: roundMoney(orderDoc.fee_at_booking),
    paid_amount: null,
    payment_status: 'pending',
    created_at: nowIso,
    paid_at: null,
    updated_at: nowIso,
    payment_method: null,
    currency: 'CNY'
  };
  try {
    await db.collection(COLLECTIONS.PAYMENT_ORDER).add({ data: newPay });
  } catch (dupErr) {
    const again = (await db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no }).limit(1).get()).data || [];
    if (again.length > 0) {
      const p0 = again[0];
      const gw0 = await invokeGateway(db, 'payCreateOrder', {
        payment_request_no: p0.payment_request_no,
        order_no,
        amount: p0.amount,
        currency: p0.currency,
        payment_deadline_at: orderDoc.payment_deadline_at
      });
      return ok({
        payment_order: p0,
        pay_params: gw0 && gw0.data && gw0.data.pay_params,
        idempotent: true
      }, '已为您恢复待支付订单，请及时付款。');
    }
    throw dupErr;
  }

  const gw = await invokeGateway(db, 'payCreateOrder', {
    payment_request_no: paymentRequestNo,
    order_no,
    amount: newPay.amount,
    currency: newPay.currency,
    payment_deadline_at: orderDoc.payment_deadline_at
  });

  return ok({
    payment_order: newPay,
    pay_params: gw && gw.data && gw.data.pay_params
  }, '支付单已准备就绪');
}

async function applyRefundGatewayResult(db, refundDoc, payDoc, orderDoc, resData) {
  if (!resData) return fail('退款服务暂时无响应，请稍后在订单页刷新进度。');

  if (resData.status === 'succeeded' && resData.callback) {
    const cb = resData.callback;
    if (!verifyPayloadSignature(cb, cb.signature)) {
      return fail('退款结果安全校验未通过，为保障资金安全已暂缓更新，请稍后刷新查看。', 403);
    }
    if (cb.refund_request_no !== refundDoc.refund_request_no || roundMoney(cb.amount) !== roundMoney(refundDoc.amount)) {
      return fail('退款金额或单号核对不一致，请稍后刷新订单确认。', 400);
    }
    const completedAt = cb.platform_time || new Date().toISOString();
    await db.collection(COLLECTIONS.REFUND_ORDER).doc(refundDoc._id).update({
      data: {
        provider_refund_no: cb.provider_refund_no,
        refund_status: 'succeeded',
        completed_at: completedAt
      }
    });
    const updated = {
      ...refundDoc,
      provider_refund_no: cb.provider_refund_no,
      refund_status: 'succeeded',
      completed_at: completedAt
    };

    const reasonLabel = refundDoc.refund_reason === 'booking_failed' ? '挂号失败自动退款' : '取消预约退款';
    await sendNotificationOnce(
      db,
      orderDoc.order_no,
      '退款成功',
      `REFUND_OK_${refundDoc.refund_request_no}`,
      `${reasonLabel}已原路退回：订单 ${orderDoc.order_no} 共退款 ¥${Number(refundDoc.amount).toFixed(2)}，请注意查收。`,
      `【退款到账通知】您的挂号订单 ${orderDoc.order_no}（${reasonLabel}）已原路退回 ¥${Number(refundDoc.amount).toFixed(2)}，请注意查收。`
    );

    return ok({ refund_order: updated }, `退款 ¥${Number(refundDoc.amount).toFixed(2)} 已原路退回成功。`);
  }

  if (resData.status === 'exception' || resData.status === 'failed') {
    const nextStatus = resData.status === 'exception' ? 'exception' : 'failed';
    await db.collection(COLLECTIONS.REFUND_ORDER).doc(refundDoc._id).update({
      data: { refund_status: nextStatus }
    });
    await sendNotificationOnce(
      db,
      orderDoc.order_no,
      '退款异常',
      `REFUND_EXC_${refundDoc.refund_request_no}`,
      `订单 ${orderDoc.order_no} 退款（¥${Number(refundDoc.amount).toFixed(2)}）暂未完成：${resData.reason || '退款通道繁忙'}。原预约已取消不受影响，您可在订单详情中安全重试退款。`
    );
    return ok({
      refund_order: { ...refundDoc, refund_status: nextStatus },
      reason: resData.reason
    }, resData.reason || '退款通道暂时繁忙，您可在订单详情中点击重试退款。');
  }

  await db.collection(COLLECTIONS.REFUND_ORDER).doc(refundDoc._id).update({
    data: { refund_status: 'processing' }
  });
  return ok({
    refund_order: { ...refundDoc, refund_status: 'processing' },
    reason: resData.reason
  }, resData.reason || '退款申请已受理，银行正在原路退回中，请稍后刷新查看。');
}

async function callGatewayAndHandleRefund(db, refundDoc, payDoc, orderDoc) {
  const gwCall = await invokeGateway(db, 'refundApply', {
    refund_request_no: refundDoc.refund_request_no,
    payment_request_no: payDoc.payment_request_no,
    provider_payment_no: payDoc.provider_payment_no,
    amount: refundDoc.amount,
    currency: payDoc.currency,
    refund_reason: refundDoc.refund_reason
  });
  const resData = gwCall && gwCall.data;
  return await applyRefundGatewayResult(db, refundDoc, payDoc, orderDoc, resData);
}

async function executeInitiateRefund(db, { order_no, payment_request_no, refund_reason, amount }) {
  const [oRes, payRes, existRefsRes] = await Promise.all([
    db.collection(COLLECTIONS.APPOINTMENT).where({ order_no }).limit(1).get(),
    db.collection(COLLECTIONS.PAYMENT_ORDER).where({ payment_request_no, order_no }).limit(1).get(),
    db.collection(COLLECTIONS.REFUND_ORDER).where({ payment_request_no }).get()
  ]);
  if (!oRes.data || oRes.data.length === 0) return fail('未找到对应的预约订单。');
  const orderDoc = oRes.data[0];

  if (!payRes.data || payRes.data.length === 0) return fail('未找到原支付记录，无法发起退款。');
  const payDoc = payRes.data[0];

  if (payDoc.payment_status !== 'paid' || !payDoc.paid_amount) {
    return fail('该订单尚未完成付款，无需办理退款。');
  }

  const existRefs = existRefsRes.data || [];
  const usedAmount = roundMoney(existRefs
    .filter(r => ['requested', 'processing', 'succeeded', 'exception'].includes(r.refund_status))
    .reduce((s, r) => s + Number(r.amount || 0), 0));

  const maxAllowed = orderDoc.refundable_amount !== null && orderDoc.refundable_amount !== undefined
    ? Math.min(Number(payDoc.paid_amount), Number(orderDoc.refundable_amount))
    : Number(payDoc.paid_amount);

  const remainQuota = roundMoney(maxAllowed - usedAmount);
  const reqAmount = roundMoney(amount !== undefined && amount !== null ? amount : remainQuota);

  if (reqAmount <= 0) {
    return ok({ skipped: true, reason: '本次取消无需退款' }, '本次取消无需退款');
  }
  if (reqAmount > remainQuota) {
    return fail(`本次最多可退 ¥${remainQuota.toFixed(2)}，请勿超额重复申请退款。`);
  }

  const nowIso = new Date().toISOString();
  const refundRequestNo = genBizNo('REF');
  const reasonKey = refund_reason || 'cancelled';
  const refundDocId = `REF_${payment_request_no}_${reasonKey}`;
  const refundDoc = {
    _id: refundDocId,
    refund_request_no: refundRequestNo,
    payment_request_no,
    provider_refund_no: null,
    refund_reason: reasonKey,
    amount: reqAmount,
    refund_status: 'processing',
    created_at: nowIso,
    completed_at: null
  };
  let savedRefund = null;
  try {
    const addRes = await db.collection(COLLECTIONS.REFUND_ORDER).add({ data: refundDoc });
    savedRefund = { _id: addRes._id || refundDocId, ...refundDoc };
  } catch (dupErr) {
    // 确定性主键互斥：同一支付单同一退款原因并发重入时，绝不创建第二笔退款单（彻底杜绝双倍退款）
    const existing = await db.collection(COLLECTIONS.REFUND_ORDER).where({ _id: refundDocId }).limit(1).get();
    if (existing.data && existing.data.length > 0) {
      return ok({
        refund_order: existing.data[0],
        idempotent: true
      }, '该订单退款已发起，请留意退款到账进度，无需重复申请。');
    }
    throw dupErr;
  }

  return await callGatewayAndHandleRefund(db, savedRefund, payDoc, orderDoc);
}

module.exports = {
  sendNotificationOnce,
  createPaymentOrderForAppointment,
  applyRefundGatewayResult,
  callGatewayAndHandleRefund,
  executeInitiateRefund
};
