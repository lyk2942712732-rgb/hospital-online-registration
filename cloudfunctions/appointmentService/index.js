const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const { invokeGateway } = require('./gatewayCore');
const {
  sendNotificationOnce,
  createPaymentOrderForAppointment,
  executeInitiateRefund
} = require('./payCore');
const {
  COLLECTIONS,
  OCCUPYING_STATUSES,
  getStatusCn,
  encryptText,
  decryptText,
  genBigIntId,
  genBizNo,
  formatDate,
  addDays,
  toBeijingIso,
  roundMoney,
  ok,
  fail
} = require('./common');

async function getAccountByOpenid(openid) {
  const authRes = await db.collection(COLLECTIONS.USER_AUTH)
    .where({ auth_provider: 'wechat', auth_type: 'oauth', auth_identifier: openid, auth_status: 'active' })
    .limit(1)
    .get();
  if (!authRes.data || authRes.data.length === 0) {
    // 首次静默建档：先落 USER_ACCOUNT，再用确定性 _id 抢占 USER_AUTH；若并发输家冲突则清理冗余账户并读取赢家账户（零竞态窗口）
    const nowIso = new Date().toISOString();
    const userId = genBigIntId();
    const accDocId = `ACC_${userId}`;
    const accountDoc = {
      _id: accDocId,
      user_id: userId,
      password_hash: null,
      mobile: null,
      created_at: nowIso,
      email: null,
      preferred_language: 'zh-CN',
      account_status: 'active',
      updated_at: nowIso,
      last_login_at: nowIso
    };
    await db.collection(COLLECTIONS.USER_ACCOUNT).add({ data: accountDoc });
    const authDocId = `AUTH_wechat_${openid}`;
    try {
      await db.collection(COLLECTIONS.USER_AUTH).add({
        data: {
          _id: authDocId,
          auth_id: genBigIntId(),
          user_id: userId,
          auth_type: 'oauth',
          auth_provider: 'wechat',
          auth_identifier: openid,
          auth_status: 'active',
          bound_at: nowIso,
          last_used_at: nowIso
        }
      });
      return accountDoc;
    } catch (dupErr) {
      await db.collection(COLLECTIONS.USER_ACCOUNT).doc(accDocId).remove().catch(() => {});
      const againAuth = await db.collection(COLLECTIONS.USER_AUTH)
        .where({ auth_provider: 'wechat', auth_type: 'oauth', auth_identifier: openid })
        .limit(1)
        .get();
      if (againAuth.data && againAuth.data.length > 0) {
        const againAcc = await db.collection(COLLECTIONS.USER_ACCOUNT)
          .where({ user_id: againAuth.data[0].user_id })
          .limit(1)
          .get();
        if (againAcc.data && againAcc.data.length > 0) return againAcc.data[0];
      }
      throw dupErr;
    }
  }
  const accRes = await db.collection(COLLECTIONS.USER_ACCOUNT)
    .where({ user_id: authRes.data[0].user_id })
    .limit(1)
    .get();
  if (!accRes.data || accRes.data.length === 0 || accRes.data[0].account_status !== 'active') {
    throw new Error('您的账户当前已被停用，请联系医院客服咨询。');
  }
  return accRes.data[0];
}

async function checkBlacklist(userId, patientId, hospitalId) {
  const nowIso = new Date().toISOString();
  const [accViolRes, patViolRes] = await Promise.all([
    db.collection(COLLECTIONS.PATIENT_VIOLATION)
      .where({ user_id: userId, violation_subject: 'account', violation_status: 'confirmed', is_blacklisted: true })
      .get(),
    db.collection(COLLECTIONS.PATIENT_VIOLATION)
      .where({ patient_id: patientId, violation_subject: 'patient', violation_status: 'confirmed', is_blacklisted: true })
      .get()
  ]);

  const checkList = (list, label) => {
    for (const v of (list || [])) {
      if (v.released_at) continue;
      if (v.blacklist_start_at <= nowIso && v.blacklist_end_at >= nowIso) {
        if (v.blacklist_scope === 'platform' || v.hospital_id === hospitalId) {
          return `${label}目前处于线上预约限制期（截至 ${v.blacklist_end_at.slice(0, 10)}），暂无法预约该医院普通门诊。如有紧急就医需求，请直接前往医院急诊窗口。`;
        }
      }
    }
    return null;
  };

  return checkList(accViolRes.data, '当前账号') || checkList(patViolRes.data, '该就诊人');
}

function formatBeijingMinute(isoStr) {
  if (!isoStr) return '';
  const d = new Date(new Date(isoStr).getTime() + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const h = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${h}:${min}`;
}

function calcCancelDeadline(rule, visitDate, visitStartIso) {
  if (!rule) return visitStartIso;
  if (rule.cancel_rule_type === 'visit_day_start') {
    return toBeijingIso(visitDate, '00:00:00');
  }
  const leadMin = Number(rule.cancel_lead_minutes || 0);
  return new Date(new Date(visitStartIso).getTime() - leadMin * 60 * 1000).toISOString();
}

async function fetchMetaNames(order) {
  const [hRes, schRes, pRes, rRes] = await Promise.all([
    db.collection(COLLECTIONS.HOSPITAL).where({ hospital_id: order.hospital_id }).limit(1).get(),
    db.collection(COLLECTIONS.SCHEDULE).where({ hospital_id: order.hospital_id, schedule_id: order.schedule_id }).limit(1).get(),
    db.collection(COLLECTIONS.PATIENT).where({ patient_id: order.patient_id }).limit(1).get(),
    db.collection(COLLECTIONS.BOOKING_RULE).where({ rule_id: order.rule_id }).limit(1).get()
  ]);
  const hosp = (hRes.data && hRes.data[0]) || {};
  const sch = (schRes.data && schRes.data[0]) || {};
  const pat = (pRes.data && pRes.data[0]) || {};
  const rule = (rRes.data && rRes.data[0]) || {};

  const [campRes, deptRes, dhRes] = await Promise.all([
    sch.campus_id ? db.collection(COLLECTIONS.CAMPUS).where({ hospital_id: order.hospital_id, campus_id: sch.campus_id }).limit(1).get() : { data: [] },
    sch.department_id ? db.collection(COLLECTIONS.DEPARTMENT).where({ hospital_id: order.hospital_id, campus_id: sch.campus_id, department_id: sch.department_id }).limit(1).get() : { data: [] },
    sch.his_doctor_code ? db.collection(COLLECTIONS.DOCTOR_HOSPITAL).where({ hospital_id: order.hospital_id, his_doctor_code: sch.his_doctor_code }).limit(1).get() : { data: [] }
  ]);
  const camp = (campRes.data && campRes.data[0]) || {};
  const dept = (deptRes.data && deptRes.data[0]) || {};
  let doctorName = '', doctorTitle = '';
  if (dhRes.data && dhRes.data[0]) {
    const docRes = await db.collection(COLLECTIONS.DOCTOR).where({ doctor_id: dhRes.data[0].doctor_id }).limit(1).get();
    if (docRes.data && docRes.data[0]) {
      doctorName = docRes.data[0].doctor_name;
      doctorTitle = docRes.data[0].professional_title;
    }
  }
  return {
    hospitalName: hosp.hospital_name || '',
    campusName: camp.campus_name || '',
    campusAddress: camp.address || '',
    departmentName: dept.department_name || '',
    doctorName,
    doctorTitle,
    roomName: sch.room_name || '',
    patientName: pat.patient_name || '',
    bookingRule: rule
  };
}

async function applyHisConfirmResult(orderDoc, hisData, metaNames) {
  const nowIso = new Date().toISOString();
  if (hisData.status === 'booked') {
    const encryptedCred = encryptText(hisData.credential_payload || '');
    const patch = {
      appointment_status: 'booked',
      his_registration_id: hisData.his_registration_id,
      sequence_no: hisData.sequence_no,
      expected_time: hisData.expected_time,
      confirmed_at: nowIso,
      updated_at: nowIso,
      lock_status: orderDoc.need_prepay ? '已确认' : null,
      credential_ciphertext: encryptedCred,
      credential_valid_until: orderDoc.visit_end_at
    };
    await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({ data: patch });

    const inAppText = `预约成功！${metaNames.hospitalName}（${metaNames.campusName}）${metaNames.departmentName} ${metaNames.doctorName}，就诊日期 ${orderDoc.appointment_date}，序号 ${hisData.sequence_no}，预计 ${String(hisData.expected_time).slice(0, 5)}，取号密码 ${hisData.pickup_code}。`;
    const smsText = `【预约挂号通知】就诊人${metaNames.patientName}已成功预约${metaNames.hospitalName}${metaNames.departmentName}（${orderDoc.appointment_date} ${hisData.sequence_no}，诊室：${metaNames.roomName}）。请携带有效实名证件提前30分钟到院取号，取号密码：${hisData.pickup_code}。取消截止时间：${formatBeijingMinute(orderDoc.cancel_deadline_at)}（实际叫号以医院现场为准）。`;
    await sendNotificationOnce(db, orderDoc.order_no, '预约成功', `BOOKED_${orderDoc.order_no}`, inAppText, smsText);

    return { ...orderDoc, ...patch };
  }

  if (hisData.status === 'unknown') {
    await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({
      data: { appointment_status: 'confirming', updated_at: nowIso }
    });
    return { ...orderDoc, appointment_status: 'confirming', _pendingReason: hisData.reason };
  }

  const failPatch = {
    appointment_status: 'booking_failed',
    lock_status: orderDoc.need_prepay ? '已释放' : null,
    cancel_reason: hisData.reason || '很抱歉，医院未能确认本次挂号。',
    updated_at: nowIso
  };
  await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({ data: failPatch });
  await sendNotificationOnce(
    db,
    orderDoc.order_no,
    '预约失败',
    `FAILED_${orderDoc.order_no}`,
    `订单 ${orderDoc.order_no} 未能确认挂号：${failPatch.cancel_reason}`,
    `【预约失败通知】您的订单 ${orderDoc.order_no} 未能确认挂号，如已付款系统将自动原路全额退回，请放心。`
  );
  return { ...orderDoc, ...failPatch };
}

async function finalizeCancellation(orderDoc, cancelledAt, cancelReason) {
  const nowIso = new Date().toISOString();
  const [ruleRes, payRes] = await Promise.all([
    db.collection(COLLECTIONS.BOOKING_RULE).where({ rule_id: orderDoc.rule_id }).limit(1).get(),
    db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no: orderDoc.order_no, payment_status: 'paid' }).get()
  ]);
  const rule = (ruleRes.data && ruleRes.data[0]) || { refund_allowed: true, refund_ratio: 1 };
  const paidOrders = payRes.data || [];
  const totalPaid = roundMoney(paidOrders.reduce((s, p) => s + Number(p.paid_amount || 0), 0));

  let refundableAmount = 0;
  if (totalPaid > 0 && rule.refund_allowed) {
    refundableAmount = roundMoney(totalPaid * Number(rule.refund_ratio || 0));
  }

  const patch = {
    appointment_status: 'cancelled',
    cancelled_at: cancelledAt || nowIso,
    cancel_reason: cancelReason || orderDoc.cancel_reason || '患者主动取消',
    refundable_amount: refundableAmount,
    updated_at: nowIso
  };
  // 原子 CAS 抢占终态迁移：确保并发取消/查单时仅由唯一胜出请求发起一次退款
  const finClaim = await db.collection(COLLECTIONS.APPOINTMENT)
    .where({ _id: orderDoc._id, appointment_status: 'cancel_pending' })
    .update({ data: patch });
  if (!finClaim.stats || finClaim.stats.updated === 0) {
    const freshOrder = (await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).get()).data || { ...orderDoc, ...patch };
    return {
      order: freshOrder,
      refundable_amount: freshOrder.refundable_amount || refundableAmount,
      refund_result: null,
      idempotent: true
    };
  }

  const refundHint = totalPaid === 0
    ? '该订单免在线预付，无需退款。'
    : (refundableAmount > 0 ? `核定可退金额 ¥${refundableAmount.toFixed(2)}，已为您发起原路退款。` : '按医院退费规则本次取消无需退款。');

  await sendNotificationOnce(
    db,
    orderDoc.order_no,
    '取消成功',
    `CANCELLED_${orderDoc.order_no}_${orderDoc.cancel_request_no}`,
    `您的挂号订单 ${orderDoc.order_no} 已退号取消，原电子就诊凭证已失效。${refundHint}`,
    `【退号成功通知】订单 ${orderDoc.order_no} 已取消成功，就诊凭证已撤销。${refundHint}`
  );

  let refundResult = null;
  if (refundableAmount > 0 && paidOrders.length > 0) {
    refundResult = await executeInitiateRefund(db, {
      order_no: orderDoc.order_no,
      payment_request_no: paidOrders[0].payment_request_no,
      refund_reason: 'cancelled',
      amount: refundableAmount
    });
  }

  return {
    order: { ...orderDoc, ...patch },
    refundable_amount: refundableAmount,
    refund_result: refundResult
  };
}

exports.main = async (event) => {
  try {
    const wxContext = cloud.getWXContext();
    const openid = wxContext.OPENID || (event && event._testOpenid) || 'demo_openid_001';
    const { action, payload = {} } = event || {};
    const account = await getAccountByOpenid(openid);

    // ==================== 1. 创建预约订单（全并发高速链路，0嵌套云函数） ====================
    if (action === 'createAppointment') {
      const { patient_id, hospital_id, schedule_id, request_token, agreed_rules } = payload;
      if (!patient_id || !hospital_id || !schedule_id || !request_token) {
        return fail('预约信息不完整，请返回重新选择就诊人和就诊时段。');
      }
      if (!agreed_rules) {
        return fail('请先阅读并勾选同意医院预约与退费规则。');
      }

      // 并发执行防重、授权绑定、实名状态、黑名单、业务规则、实时排班、重复占号 7 项核验！
      const [dupToken, bindRes, patRes, blockMsg, ruleRes, hisSchCall, dupSlot] = await Promise.all([
        db.collection(COLLECTIONS.APPOINTMENT).where({ user_id: account.user_id, request_token }).limit(1).get(),
        db.collection(COLLECTIONS.USER_PATIENT).where({ user_id: account.user_id, patient_id: Number(patient_id), binding_status: 'active' }).limit(1).get(),
        db.collection(COLLECTIONS.PATIENT).where({ patient_id: Number(patient_id) }).limit(1).get(),
        checkBlacklist(account.user_id, Number(patient_id), hospital_id),
        db.collection(COLLECTIONS.BOOKING_RULE).where({ hospital_id }).orderBy('version_no', 'desc').limit(1).get(),
        invokeGateway(db, 'hisQuerySchedules', { hospital_id, schedule_id }),
        db.collection(COLLECTIONS.APPOINTMENT).where({
          patient_id: Number(patient_id),
          hospital_id,
          schedule_id,
          appointment_status: _.in(OCCUPYING_STATUSES)
        }).limit(1).get()
      ]);

      // 1.1 防重幂等
      if (dupToken.data && dupToken.data.length > 0) {
        const existOrder = dupToken.data[0];
        const payRes = await db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no: existOrder.order_no }).limit(1).get();
        return ok({
          order: existOrder,
          payment_order: (payRes.data && payRes.data[0]) || null,
          idempotent: true
        }, '您的预约已提交成功，已为您打开原订单。');
      }

      if (!bindRes.data || bindRes.data.length === 0) {
        return fail('当前账号暂未绑定该就诊人，请先在「就诊人管理」中添加并完成授权。');
      }
      if (!patRes.data || patRes.data.length === 0 || patRes.data[0].real_name_status !== 'verified') {
        return fail('该就诊人尚未完成实名核验，请先在「就诊人管理」中完成实名认证。');
      }
      if (blockMsg) {
        return fail(blockMsg, 403);
      }

      const rule = ruleRes.data && ruleRes.data[0];
      if (!rule) return fail('暂未获取到该医院的预约规则，请稍后重试。');

      const hisList = (hisSchCall && hisSchCall.data && hisSchCall.data.schedules) || [];
      if (hisList.length === 0) return fail('未找到该排班信息，请返回刷新排班表后重试。');
      const sch = hisList[0];

      if (sch.source_status !== 'available') {
        return fail(`很抱歉，该时段排班${sch.source_status === 'stopped' ? '已停诊' : '暂未开放'}，请更换其他日期或医生。`);
      }
      if (sch.remaining_count <= 0) {
        return fail('该时段号源刚刚约满，请更换其他日期或医生。');
      }

      const today = formatDate(new Date());
      const maxDate = addDays(today, Number(rule.booking_days || 14));
      if (sch.visit_date < today || sch.visit_date > maxDate) {
        return fail(`该就诊日期超出医院允许的提前 ${rule.booking_days} 天预约范围，请选择其他日期。`);
      }

      // 校验当天已过停挂时间（门诊结束前30分钟停止线上挂号）
      const visitStartIso = toBeijingIso(sch.visit_date, sch.start_time);
      const visitEndIso = toBeijingIso(sch.visit_date, sch.end_time);
      const bookingCutoffMs = new Date(visitEndIso).getTime() - 30 * 60 * 1000;
      if (Date.now() >= bookingCutoffMs) {
        return fail('该时段门诊即将结束或已停止当天线上挂号，请选择其他时段或日期。');
      }

      if (dupSlot.data && dupSlot.data.length > 0) {
        return fail('该就诊人已预约过同一医生的此时段号源，请勿重复预约，可在「我的预约」中查看。');
      }

      // 校验同就诊人当日在本院同科室是否已预约其他医生（防止同科重复占号）
      const sameDayRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({
          patient_id: Number(patient_id),
          hospital_id,
          appointment_date: sch.visit_date,
          appointment_status: _.in(OCCUPYING_STATUSES)
        })
        .limit(10)
        .get();
      if (sameDayRes.data && sameDayRes.data.length > 0) {
        const existSchIds = Array.from(new Set(sameDayRes.data.map(o => o.schedule_id)));
        const existSchRes = await db.collection(COLLECTIONS.SCHEDULE)
          .where({ hospital_id, schedule_id: _.in(existSchIds) })
          .limit(20)
          .get();
        const sameDeptHit = (existSchRes.data || []).find(es => es.department_id === sch.department_id);
        if (sameDeptHit) {
          return fail('该就诊人当日已预约过本院同一科室的号源，请勿重复挂号，可在「我的预约」中查看。');
        }
      }

      // 建单
      const nowIso = new Date().toISOString();
      const orderNo = genBizNo('ORD');
      const cancelDeadlineIso = calcCancelDeadline(rule, sch.visit_date, visitStartIso);

      const reqDocId = `REQ_${account.user_id}_${String(request_token).replace(/[^A-Za-z0-9_-]/g, '')}`.slice(0, 120);
      const newOrder = {
        _id: reqDocId,
        order_no: orderNo,
        user_id: account.user_id,
        patient_id: Number(patient_id),
        request_token,
        hospital_id,
        schedule_id,
        rule_id: rule.rule_id,
        fee_at_booking: roundMoney(sch.registration_fee),
        need_prepay: Boolean(sch.need_prepay),
        appointment_status: 'validating',
        his_registration_id: null,
        sequence_no: null,
        appointment_date: sch.visit_date,
        expected_time: null,
        payment_deadline_at: null,
        cancel_deadline_at: cancelDeadlineIso,
        cancel_request_no: null,
        cancel_reason: null,
        created_at: nowIso,
        confirmed_at: null,
        cancelled_at: null,
        updated_at: nowIso,
        confirm_request_no: null,
        visit_start_at: visitStartIso,
        visit_end_at: visitEndIso,
        lock_request_no: null,
        his_lock_token: null,
        lock_status: null,
        lock_expires_at: null,
        release_request_no: null,
        credential_ciphertext: null,
        credential_valid_until: null,
        refundable_amount: null
      };

      let addRes = null;
      try {
        addRes = await db.collection(COLLECTIONS.APPOINTMENT).add({ data: newOrder });
      } catch (dupErr) {
        // 确定性主键冲突：同一 request_token 并发重放，直接幂等返回原订单
        const existRes = await db.collection(COLLECTIONS.APPOINTMENT).where({ _id: reqDocId }).limit(1).get();
        if (existRes.data && existRes.data.length > 0) {
          const existOrder = existRes.data[0];
          const payRes = await db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no: existOrder.order_no }).limit(1).get();
          return ok({
            order: existOrder,
            payment_order: (payRes.data && payRes.data[0]) || null,
            idempotent: true
          }, '您的预约已提交成功，已为您打开原订单。');
        }
        throw dupErr;
      }
      const orderDoc = { _id: addRes._id || reqDocId, ...newOrder };

      // 写后二次并发仲裁：拦截「多账号亲友代办同一就诊人同时抢同一时段号源」
      const postDupRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({
          patient_id: Number(patient_id),
          hospital_id,
          schedule_id,
          appointment_status: _.in(OCCUPYING_STATUSES)
        })
        .orderBy('created_at', 'asc')
        .limit(5)
        .get();
      const occupyingList = (postDupRes.data || []).sort((a, b) => {
        if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
        return a._id < b._id ? -1 : 1;
      });
      if (occupyingList.length > 1 && occupyingList[0]._id !== orderDoc._id) {
        await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).remove().catch(() => {});
        return fail('该就诊人刚在其他设备或亲友账号提交了此时段预约，请勿重复预约。');
      }

      // 分支 A：需预付 -> 锁号 -> 自动建支付单（全程同进程，极速响应）
      if (orderDoc.need_prepay) {
        const lockRequestNo = genBizNo('LCK');
        const timeoutMin = Number(rule.payment_timeout_minutes || 15);
        await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({
          data: {
            appointment_status: 'locking',
            lock_request_no: lockRequestNo,
            lock_status: '申请中',
            updated_at: new Date().toISOString()
          }
        });
        orderDoc.appointment_status = 'locking';
        orderDoc.lock_request_no = lockRequestNo;
        orderDoc.lock_status = '申请中';

        const lockCall = await invokeGateway(db, 'hisLockSlot', {
          hospital_id,
          schedule_id,
          lock_request_no: lockRequestNo,
          order_no: orderNo,
          lock_minutes: timeoutMin
        });
        const lockData = lockCall && lockCall.data;

        if (lockData && lockData.status === 'locked') {
          const patch = {
            appointment_status: 'pending_payment',
            his_lock_token: lockData.his_lock_token,
            lock_status: '已锁定',
            lock_expires_at: lockData.lock_expires_at,
            payment_deadline_at: lockData.lock_expires_at,
            updated_at: new Date().toISOString()
          };
          await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({ data: patch });
          const updatedOrder = { ...orderDoc, ...patch };
          const payCall = await createPaymentOrderForAppointment(db, updatedOrder);

          return ok({
            order: updatedOrder,
            payment_order: payCall && payCall.data && payCall.data.payment_order,
            pay_params: payCall && payCall.data && payCall.data.pay_params
          }, `已为您锁定号源，请在 ${timeoutMin} 分钟内完成支付。`);
        }

        if (lockData && lockData.status === 'unknown') {
          await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({
            data: { lock_status: '待核对', updated_at: new Date().toISOString() }
          });
          return ok({
            order: { ...orderDoc, lock_status: '待核对' },
            pending_reason: lockData.reason
          }, lockData.reason || '医院锁号响应较慢，请稍后查询最新进度。');
        }

        const failPatch = {
          appointment_status: 'booking_failed',
          lock_status: '失败',
          cancel_reason: (lockData && lockData.reason) || '很抱歉，号源锁定失败，请重新选择时段。',
          updated_at: new Date().toISOString()
        };
        await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({ data: failPatch });
        return ok({ order: { ...orderDoc, ...failPatch } }, failPatch.cancel_reason);
      }

      // 分支 B：免预付 -> 直接确认挂号
      const confirmRequestNo = genBizNo('CFM');
      await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({
        data: {
          appointment_status: 'confirming',
          confirm_request_no: confirmRequestNo,
          updated_at: new Date().toISOString()
        }
      });
      orderDoc.appointment_status = 'confirming';
      orderDoc.confirm_request_no = confirmRequestNo;

      const [confirmCall, metaNames] = await Promise.all([
        invokeGateway(db, 'hisConfirmRegistration', {
          hospital_id,
          schedule_id,
          order_no: orderNo,
          confirm_request_no: confirmRequestNo
        }),
        fetchMetaNames(orderDoc)
      ]);
      const confirmData = (confirmCall && confirmCall.data) || { status: 'failed', reason: '医院挂号系统暂时无响应，请稍后重试。' };
      const finalOrder = await applyHisConfirmResult(orderDoc, confirmData, metaNames);
      return ok(
        { order: finalOrder },
        finalOrder.appointment_status === 'booked'
          ? '恭喜您预约成功，请按时携带有效证件到院就诊。'
          : (finalOrder._pendingReason || finalOrder.cancel_reason || '预约正在确认中，请稍后查看进度。')
      );
    }

    // ==================== 2. 沿用原业务号主动查单 ====================
    if (action === 'pollOrderStatus') {
      const { order_no } = payload;
      const oRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ order_no, user_id: account.user_id })
        .limit(1)
        .get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到该预约订单，请返回订单列表刷新。');
      const orderDoc = oRes.data[0];

      if (orderDoc.appointment_status === 'locking') {
        const qRes = await invokeGateway(db, 'hisQueryLock', { lock_request_no: orderDoc.lock_request_no });
        const d = qRes && qRes.data;
        if (d && d.status === 'locked') {
          const patch = {
            appointment_status: 'pending_payment',
            his_lock_token: d.his_lock_token,
            lock_status: '已锁定',
            lock_expires_at: d.lock_expires_at,
            payment_deadline_at: d.lock_expires_at,
            updated_at: new Date().toISOString()
          };
          await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({ data: patch });
          const updatedOrder = { ...orderDoc, ...patch };
          const payCall = await createPaymentOrderForAppointment(db, updatedOrder);
          return ok({
            order: updatedOrder,
            payment_order: payCall && payCall.data && payCall.data.payment_order
          }, '已确认锁号成功，现在可以继续完成支付。');
        }
        return ok({ order: orderDoc }, '医院仍在核实锁号状态，请稍后再试。');
      }

      if (orderDoc.appointment_status === 'confirming') {
        const qRes = await invokeGateway(db, 'hisQueryRegistration', { confirm_request_no: orderDoc.confirm_request_no });
        const d = qRes && qRes.data;
        if (d && d.status === 'booked') {
          const metaNames = await fetchMetaNames(orderDoc);
          const updated = await applyHisConfirmResult(orderDoc, d, metaNames);
          return ok({ order: updated }, '医院已确认挂号成功，电子就诊凭证已生成。');
        }
        return ok({ order: orderDoc }, '医院仍在确认中，请稍后再次查询。');
      }

      if (orderDoc.appointment_status === 'cancel_pending') {
        const qRes = await invokeGateway(db, 'hisQueryCancel', {
          cancel_request_no: orderDoc.cancel_request_no,
          his_registration_id: orderDoc.his_registration_id
        });
        const d = qRes && qRes.data;
        if (d && d.status === 'cancelled') {
          const fin = await finalizeCancellation(orderDoc, d.cancelled_at, orderDoc.cancel_reason);
          return ok(fin, '医院已确认退号成功，原电子凭证已撤销。');
        }
        return ok({ order: orderDoc }, '医院仍在处理您的退号申请，请稍后再查。');
      }

      if (['pending_payment', 'payment_checking'].includes(orderDoc.appointment_status)) {
        const payCheck = await cloud.callFunction({
          name: 'paymentRefundService',
          data: { action: 'checkPaymentStatus', _testOpenid: openid, payload: { order_no } }
        });
        return payCheck.result;
      }

      return ok({ order: orderDoc }, `当前订单状态为「${getStatusCn(orderDoc.appointment_status)}」。`);
    }

    // ==================== 3. 取消预约申请 ====================
    if (action === 'cancelAppointment') {
      const { order_no, cancel_reason = '个人行程变更' } = payload;
      const oRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ order_no, user_id: account.user_id })
        .limit(1)
        .get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到该预约订单，请刷新后重试。');
      const orderDoc = oRes.data[0];

      const nowIso = new Date().toISOString();

      // 分支 1：付款之前主动取消（pending_payment -> 核实未支付关单 -> 释放医院锁号 -> closed）
      if (orderDoc.appointment_status === 'pending_payment') {
        const payRes = await db.collection(COLLECTIONS.PAYMENT_ORDER)
          .where({ order_no })
          .orderBy('created_at', 'desc')
          .limit(1)
          .get();
        const payDoc = (payRes.data && payRes.data[0]) || null;

        if (payDoc && payDoc.payment_status === 'paid') {
          return fail('系统检测到您已完成付款，请点击「刷新支付结果」查看挂号进度，暂不可按未支付关闭。');
        }
        if (payDoc) {
          const closeGw = await invokeGateway(db, 'payCloseOrder', { payment_request_no: payDoc.payment_request_no });
          if (closeGw && closeGw.data && closeGw.data.status === 'already_paid') {
            return fail('系统检测到您刚完成付款，已为您保留订单，请点击「刷新支付结果」获取电子凭证。');
          }
        }

        const releaseRequestNo = genBizNo('REL');
        const closeReason = cancel_reason ? `付款前主动取消（${cancel_reason}）` : '付款前主动取消订单';
        const closeClaim = await db.collection(COLLECTIONS.APPOINTMENT)
          .where({ _id: orderDoc._id, appointment_status: 'pending_payment' })
          .update({
            data: {
              appointment_status: 'closed',
              lock_status: '已释放',
              release_request_no: releaseRequestNo,
              cancel_reason: closeReason,
              cancelled_at: nowIso,
              updated_at: nowIso
            }
          });
        if (!closeClaim.stats || closeClaim.stats.updated === 0) {
          return fail('订单状态已更新，请刷新页面查看最新进度。');
        }

        const sideTasks = [
          sendNotificationOnce(
            db,
            orderDoc.order_no,
            '订单关闭',
            `USER_CANCEL_UNPAID_${orderDoc.order_no}`,
            `您已主动取消待支付订单 ${orderDoc.order_no}，锁定号源已立即释放，不产生任何费用与违约记录。`
          )
        ];
        if (orderDoc.lock_request_no) {
          sideTasks.push(invokeGateway(db, 'hisReleaseSlot', {
            lock_request_no: orderDoc.lock_request_no,
            release_request_no: releaseRequestNo
          }));
        }
        if (payDoc) {
          sideTasks.push(
            db.collection(COLLECTIONS.PAYMENT_ORDER)
              .where({ _id: payDoc._id, payment_status: _.in(['pending', 'unknown']) })
              .update({ data: { payment_status: 'closed', updated_at: nowIso } })
          );
        }
        await Promise.all(sideTasks);

        return ok({
          order: {
            ...orderDoc,
            appointment_status: 'closed',
            lock_status: '已释放',
            release_request_no: releaseRequestNo,
            cancel_reason: closeReason,
            cancelled_at: nowIso
          },
          pending_cancelled: true
        }, '已为您取消该待支付订单，锁定号源已立即释放，您可随时重新预约。');
      }

      // 分支 2：已预约成功（booked -> 校验取消截止时间 -> 申请医院退号 -> 必要时原路退款）
      if (orderDoc.appointment_status !== 'booked') {
        return fail(`该订单当前为「${getStatusCn(orderDoc.appointment_status)}」，暂时无法申请取消。`);
      }

      if (orderDoc.cancel_deadline_at && nowIso > orderDoc.cancel_deadline_at) {
        return fail(`已超过医院规定的取消截止时间（${formatBeijingMinute(orderDoc.cancel_deadline_at)}），无法在线上退号。`);
      }

      const cancelRequestNo = orderDoc.cancel_request_no || genBizNo('CNL');
      // 原子 CAS 抢占退号资格：防止双设备或连点并发发起两次退号
      const cancelClaim = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ _id: orderDoc._id, appointment_status: 'booked' })
        .update({
          data: {
            appointment_status: 'cancel_pending',
            cancel_request_no: cancelRequestNo,
            cancel_reason,
            updated_at: nowIso
          }
        });
      if (!cancelClaim.stats || cancelClaim.stats.updated === 0) {
        return fail('该订单的退号申请正在处理中或状态已更新，请刷新页面查看。');
      }
      orderDoc.appointment_status = 'cancel_pending';
      orderDoc.cancel_request_no = cancelRequestNo;
      orderDoc.cancel_reason = cancel_reason;

      const hisCancel = await invokeGateway(db, 'hisCancelRegistration', {
        hospital_id: orderDoc.hospital_id,
        his_registration_id: orderDoc.his_registration_id,
        cancel_request_no: cancelRequestNo,
        cancel_reason
      });
      const resData = hisCancel && hisCancel.data;

      if (resData && resData.status === 'cancelled') {
        const fin = await finalizeCancellation(orderDoc, resData.cancelled_at, cancel_reason);
        const msg = fin.refundable_amount > 0
          ? `退号成功，电子凭证已撤销。已核定退款 ¥${fin.refundable_amount.toFixed(2)}，请留意退款到账进度。`
          : '退号成功，电子就诊凭证已撤销。';
        return ok(fin, msg);
      }

      if (resData && resData.status === 'rejected') {
        await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({
          data: { appointment_status: 'booked', updated_at: new Date().toISOString() }
        });
        return fail(resData.reason || '医院未能同意本次退号申请，您的原预约仍保持有效。', 409, {
          order: { ...orderDoc, appointment_status: 'booked' }
        });
      }

      return ok({
        order: orderDoc,
        pending_reason: (resData && resData.reason) || '退号申请已提交，医院正在处理中，请稍后查询进度。'
      }, (resData && resData.reason) || '退号申请已提交，请稍后点击「查询最新处理进度」。');
    }

    // ==================== 4. 订单列表（批量并发加载，避免 N+1 查询） ====================
    if (action === 'listOrders') {
      const { statusGroup = 'all' } = payload;
      const oRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ user_id: account.user_id })
        .orderBy('created_at', 'desc')
        .limit(100)
        .get();
      const allOrders = oRes.data || [];
      let orders = allOrders;

      if (statusGroup === 'pending') {
        orders = allOrders.filter(o => ['validating', 'locking', 'pending_payment', 'payment_checking', 'confirming', 'cancel_pending'].includes(o.appointment_status));
      } else if (statusGroup === 'booked') {
        orders = allOrders.filter(o => ['booked', 'checked_in', 'in_consultation'].includes(o.appointment_status));
      } else if (statusGroup === 'done') {
        orders = allOrders.filter(o => ['completed', 'cancelled', 'booking_failed', 'closed', 'no_show'].includes(o.appointment_status));
      }

      if (allOrders.length === 0) {
        return ok({
          list: [],
          stats: { upcomingCount: 0, pendingPayCount: 0, refundActiveCount: 0, totalCount: 0 },
          upcomingOrder: null
        });
      }

      const allOrderNos = allOrders.map(o => o.order_no);
      const schIds = Array.from(new Set(allOrders.map(o => o.schedule_id)));
      const patIds = Array.from(new Set(allOrders.map(o => o.patient_id)));
      const [payRes, patRes, hospRes, campRes, deptRes, docRes, dhRes, schRes] = await Promise.all([
        db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no: _.in(allOrderNos) }).limit(200).get(),
        patIds.length > 0 ? db.collection(COLLECTIONS.PATIENT).where({ patient_id: _.in(patIds) }).limit(200).get() : { data: [] },
        db.collection(COLLECTIONS.HOSPITAL).limit(100).get(),
        db.collection(COLLECTIONS.CAMPUS).limit(200).get(),
        db.collection(COLLECTIONS.DEPARTMENT).limit(1000).get(),
        db.collection(COLLECTIONS.DOCTOR).limit(1000).get(),
        db.collection(COLLECTIONS.DOCTOR_HOSPITAL).limit(1000).get(),
        db.collection(COLLECTIONS.SCHEDULE).where({ schedule_id: _.in(schIds) }).limit(200).get()
      ]);

      const payMap = {};
      const payReqNos = [];
      (payRes.data || []).forEach(p => {
        payMap[p.order_no] = p;
        payReqNos.push(p.payment_request_no);
      });
      const refRes = payReqNos.length > 0
        ? await db.collection(COLLECTIONS.REFUND_ORDER).where({ payment_request_no: _.in(payReqNos) }).get()
        : { data: [] };
      const refByPay = {};
      (refRes.data || []).forEach(r => {
        if (!refByPay[r.payment_request_no]) refByPay[r.payment_request_no] = [];
        refByPay[r.payment_request_no].push(r);
      });

      const patMap = {};
      (patRes.data || []).forEach(p => { patMap[p.patient_id] = p; });
      const hospMap = {};
      (hospRes.data || []).forEach(h => { hospMap[h.hospital_id] = h; });
      const campMap = {};
      (campRes.data || []).forEach(c => { campMap[`${c.hospital_id}__${c.campus_id}`] = c; });
      const deptMap = {};
      (deptRes.data || []).forEach(d => { deptMap[`${d.hospital_id}__${d.campus_id}__${d.department_id}`] = d; });
      const docMap = {};
      (docRes.data || []).forEach(d => { docMap[d.doctor_id] = d; });
      const dhMap = {};
      (dhRes.data || []).forEach(dh => { dhMap[`${dh.hospital_id}__${dh.his_doctor_code}`] = dh.doctor_id; });
      const schMap = {};
      (schRes.data || []).forEach(s => { schMap[`${s.hospital_id}__${s.schedule_id}`] = s; });

      const enrichOne = (o) => {
        const sch = schMap[`${o.hospital_id}__${o.schedule_id}`] || {};
        const camp = campMap[`${o.hospital_id}__${sch.campus_id}`] || {};
        const dept = deptMap[`${o.hospital_id}__${sch.campus_id}__${sch.department_id}`] || {};
        const docId = dhMap[`${o.hospital_id}__${sch.his_doctor_code}`];
        const doc = docMap[docId] || {};
        const pay = payMap[o.order_no] || null;
        const refunds = pay ? (refByPay[pay.payment_request_no] || []) : [];
        return {
          ...o,
          hospital_name: (hospMap[o.hospital_id] && hospMap[o.hospital_id].hospital_name) || '',
          campus_name: camp.campus_name || '',
          department_name: dept.department_name || '',
          doctor_name: doc.doctor_name || '',
          doctor_title: doc.professional_title || '',
          room_name: sch.room_name || '',
          patient_name: (patMap[o.patient_id] && patMap[o.patient_id].patient_name) || '',
          payment_summary: pay ? {
            payment_request_no: pay.payment_request_no,
            payment_status: pay.payment_status,
            amount: pay.amount,
            paid_amount: pay.paid_amount
          } : null,
          refund_summary: refunds.length > 0 ? refunds[refunds.length - 1] : null
        };
      };

      const allEnriched = allOrders.map(enrichOne);
      const today = formatDate(new Date());
      const upcomingList = allEnriched
        .filter(o => o.appointment_status === 'booked' && o.appointment_date >= today)
        .sort((a, b) => String(a.visit_start_at).localeCompare(String(b.visit_start_at)));

      const stats = {
        upcomingCount: allEnriched.filter(o => ['booked', 'checked_in', 'in_consultation'].includes(o.appointment_status)).length,
        pendingPayCount: allEnriched.filter(o => ['pending_payment', 'payment_checking'].includes(o.appointment_status)).length,
        refundActiveCount: allEnriched.filter(o => o.refund_summary && ['requested', 'processing', 'exception'].includes(o.refund_summary.refund_status)).length,
        totalCount: allEnriched.length
      };

      const orderSet = new Set(orders.map(o => o.order_no));
      let filtered = allEnriched.filter(o => orderSet.has(o.order_no));
      if (statusGroup === 'refund') {
        filtered = allEnriched.filter(o => Boolean(o.refund_summary));
      }

      return ok({
        list: filtered,
        stats,
        upcomingOrder: upcomingList[0] || null
      });
    }

    if (action === 'getOrderDetail') {
      const { order_no } = payload;
      const oRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ order_no, user_id: account.user_id })
        .limit(1)
        .get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到该订单信息，可能不存在或无权查看。');
      const orderDoc = oRes.data[0];

      const [meta, payRes, notifRes] = await Promise.all([
        fetchMetaNames(orderDoc),
        db.collection(COLLECTIONS.PAYMENT_ORDER).where({ order_no }).orderBy('created_at', 'desc').get(),
        db.collection(COLLECTIONS.NOTIFICATION).where({ order_no }).orderBy('created_at', 'desc').get()
      ]);

      const payments = payRes.data || [];
      const payReqNos = payments.map(p => p.payment_request_no);
      const refRes = payReqNos.length > 0
        ? await db.collection(COLLECTIONS.REFUND_ORDER).where({ payment_request_no: _.in(payReqNos) }).orderBy('created_at', 'desc').get()
        : { data: [] };

      const isCredentialValid = ['booked', 'checked_in', 'in_consultation'].includes(orderDoc.appointment_status) && Boolean(orderDoc.credential_ciphertext);
      let credential = null;
      // 已取消订单也保留脱敏凭证结构用于盖「已撤销」作废印章展示
      if (orderDoc.credential_ciphertext) {
        try {
          credential = JSON.parse(decryptText(orderDoc.credential_ciphertext));
        } catch (e) {
          credential = null;
        }
      }

      // 组装清晰的订单处理时间线
      const timeline = [];
      timeline.push({ time: orderDoc.created_at, kind: 'info', text: '提交预约申请，通过身份与规则校验并创建订单' });
      if (orderDoc.lock_request_no) {
        timeline.push({ time: orderDoc.created_at, kind: orderDoc.lock_status === '失败' ? 'err' : 'info', text: `向医院请求锁号（${orderDoc.lock_status || '处理中'}）` });
      }
      for (const p of payments) {
        if (p.payment_status === 'paid' && p.paid_at) {
          timeline.push({ time: p.paid_at, kind: 'ok', text: `在线支付 ¥${Number(p.paid_amount || p.amount).toFixed(2)} 已核验成功` });
        } else if (p.payment_status === 'closed') {
          timeline.push({ time: p.updated_at, kind: 'muted', text: '超时未支付，支付单已核对关闭并释放号源' });
        }
      }
      if (orderDoc.confirmed_at) {
        timeline.push({ time: orderDoc.confirmed_at, kind: 'ok', text: `医院确认挂号成功（序号 ${orderDoc.sequence_no || ''}），电子就诊凭证生效` });
      }
      if (orderDoc.appointment_status === 'booking_failed') {
        timeline.push({ time: orderDoc.updated_at, kind: 'err', text: orderDoc.cancel_reason || '医院未能确认挂号' });
      }
      if (orderDoc.cancelled_at) {
        timeline.push({ time: orderDoc.cancelled_at, kind: 'muted', text: `医院确认退号成功（原因：${orderDoc.cancel_reason || '患者取消'}），电子凭证已撤销` });
      }
      for (const r of (refRes.data || [])) {
        if (r.refund_status === 'succeeded') {
          timeline.push({ time: r.completed_at || r.created_at, kind: 'ok', text: `原路退款 ¥${Number(r.amount).toFixed(2)} 已成功到账` });
        } else if (r.refund_status === 'exception' || r.refund_status === 'failed') {
          timeline.push({ time: r.created_at, kind: 'err', text: `退款 ¥${Number(r.amount).toFixed(2)} 暂遇通道异常（预约不恢复，可安全重试）` });
        } else {
          timeline.push({ time: r.created_at, kind: 'warn', text: `已发起原路退款 ¥${Number(r.amount).toFixed(2)}，处理中` });
        }
      }
      timeline.sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));

      return ok({
        order: orderDoc,
        meta,
        credential_valid: isCredentialValid,
        credential,
        payments,
        refunds: refRes.data || [],
        notifications: notifRes.data || [],
        timeline
      });
    }

    // ==================== 5. 通知消息中心 ====================
    if (action === 'listNotifications') {
      const { channel = 'all' } = payload;
      const myOrders = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ user_id: account.user_id })
        .field({ order_no: true })
        .limit(200)
        .get();
      const orderNos = (myOrders.data || []).map(o => o.order_no);
      if (orderNos.length === 0) return ok({ list: [], unreadCount: 0 });

      const q = { order_no: _.in(orderNos) };
      if (channel === 'in_app' || channel === 'sms') q.channel = channel;

      const nRes = await db.collection(COLLECTIONS.NOTIFICATION)
        .where(q)
        .orderBy('created_at', 'desc')
        .limit(100)
        .get();
      const list = nRes.data || [];
      const unreadCount = list.filter(n => n.channel === 'in_app' && !n.read_at).length;
      return ok({ list, unreadCount });
    }

    if (action === 'markNotificationRead') {
      const { notification_id } = payload;
      const nRes = await db.collection(COLLECTIONS.NOTIFICATION)
        .where({ notification_id: Number(notification_id), channel: 'in_app' })
        .limit(1)
        .get();
      if (nRes.data && nRes.data.length > 0 && !nRes.data[0].read_at) {
        await db.collection(COLLECTIONS.NOTIFICATION).doc(nRes.data[0]._id).update({
          data: { read_at: new Date().toISOString() }
        });
      }
      return ok({ notification_id: Number(notification_id) });
    }

    // ==================== 6. 调试台专用：医院就诊状态推送与爽约黑名单 ====================
    if (action === 'simulateVisitProgress') {
      const { order_no, target_status } = payload;
      const allowed = ['checked_in', 'in_consultation', 'completed', 'no_show'];
      if (!allowed.includes(target_status)) return fail('不支持的目标就诊状态。');

      const oRes = await db.collection(COLLECTIONS.APPOINTMENT)
        .where({ order_no, user_id: account.user_id })
        .limit(1)
        .get();
      if (!oRes.data || oRes.data.length === 0) return fail('未找到对应订单。');
      const orderDoc = oRes.data[0];

      if (orderDoc.his_registration_id) {
        await invokeGateway(db, 'hisUpdateVisitStatus', {
          his_registration_id: orderDoc.his_registration_id,
          visit_status: target_status
        });
      }

      const nowIso = new Date().toISOString();
      await db.collection(COLLECTIONS.APPOINTMENT).doc(orderDoc._id).update({
        data: { appointment_status: target_status, updated_at: nowIso }
      });

      let violationRecord = null;
      if (target_status === 'no_show') {
        const dupV = await db.collection(COLLECTIONS.PATIENT_VIOLATION)
          .where({ order_no: orderDoc.order_no, violation_type: 'no_show', violation_subject: 'patient', patient_id: orderDoc.patient_id })
          .limit(1)
          .get();
        if (!dupV.data || dupV.data.length === 0) {
          const ruleRes = await db.collection(COLLECTIONS.BOOKING_RULE).where({ rule_id: orderDoc.rule_id }).limit(1).get();
          const rule = (ruleRes.data && ruleRes.data[0]) || {
            no_show_limit: 3, no_show_window_days: 180, blacklist_duration_days: 30, no_show_scope: 'hospital'
          };

          const qViol = {
            patient_id: orderDoc.patient_id,
            violation_subject: 'patient',
            violation_type: 'no_show',
            violation_status: 'confirmed'
          };
          if (rule.no_show_scope === 'hospital') qViol.hospital_id = orderDoc.hospital_id;
          const prevRes = await db.collection(COLLECTIONS.PATIENT_VIOLATION).where(qViol).get();
          let validPrev = prevRes.data || [];
          if (rule.no_show_window_days) {
            const cutoff = new Date(Date.now() - rule.no_show_window_days * 86400000).toISOString();
            validPrev = validPrev.filter(v => v.occurred_at >= cutoff);
          }

          const newCount = validPrev.length + 1;
          const triggerBlacklist = newCount > Number(rule.no_show_limit || 3);
          const endIso = new Date(Date.now() + Number(rule.blacklist_duration_days || 30) * 86400000).toISOString();

          violationRecord = {
            violation_id: genBigIntId(),
            patient_id: orderDoc.patient_id,
            order_no: orderDoc.order_no,
            hospital_id: orderDoc.hospital_id,
            rule_id: orderDoc.rule_id,
            violation_type: 'no_show',
            violation_reason: `订单 ${orderDoc.order_no} 未按时就诊记为爽约（周期内第 ${newCount} 次）`,
            violation_status: 'confirmed',
            occurred_at: nowIso,
            is_blacklisted: triggerBlacklist,
            blacklist_scope: triggerBlacklist ? rule.no_show_scope : null,
            blacklist_reason: triggerBlacklist ? `周期内爽约已达 ${newCount} 次（超过上限 ${rule.no_show_limit} 次），触发线上预约限制` : null,
            blacklist_start_at: triggerBlacklist ? nowIso : null,
            blacklist_end_at: triggerBlacklist ? endIso : null,
            released_at: null,
            created_at: nowIso,
            user_id: null,
            violation_subject: 'patient'
          };
          await db.collection(COLLECTIONS.PATIENT_VIOLATION).add({ data: violationRecord });

          await sendNotificationOnce(
            db,
            orderDoc.order_no,
            triggerBlacklist ? '爽约限制通知' : '爽约提醒',
            `NOSHOW_${orderDoc.order_no}`,
            triggerBlacklist
              ? `订单 ${orderDoc.order_no} 未按时就诊已记爽约（累计第 ${newCount} 次，超过 ${rule.no_show_limit} 次上限），将限制线上预约 ${rule.blacklist_duration_days} 天。`
              : `订单 ${orderDoc.order_no} 未按时就诊已记爽约（累计第 ${newCount} 次，超过 ${rule.no_show_limit} 次将限制线上预约）。`
          );
        }
      }

      return ok({
        order_no,
        appointment_status: target_status,
        violation: violationRecord
      }, `就诊状态已更新为「${getStatusCn(target_status)}」。`);
    }

    if (action === 'seedDemoThreeNoShows') {
      const { patient_id, hospital_id = 'HOSP_ZJ_ZY1', count = 4 } = payload;
      const ruleRes = await db.collection(COLLECTIONS.BOOKING_RULE).where({ hospital_id }).orderBy('version_no', 'desc').limit(1).get();
      const rule = (ruleRes.data && ruleRes.data[0]) || {
        rule_id: 9001,
        no_show_limit: 3,
        no_show_window_days: 180,
        blacklist_duration_days: 30,
        no_show_scope: 'hospital'
      };
      const limit = Number(rule.no_show_limit || 3);
      const totalSeed = Math.max(1, Number(count) || (limit + 1));
      const durationDays = Number(rule.blacklist_duration_days || 30);
      const scope = rule.no_show_scope || 'hospital';
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      const endIso = new Date(now + durationDays * 86400000).toISOString();

      const indices = [];
      for (let i = 1; i <= totalSeed; i++) indices.push(i);

      await Promise.all(indices.map(i => {
        const occ = new Date(now - (totalSeed - i) * 86400000).toISOString();
        const isTrigger = i === totalSeed && totalSeed > limit;
        return db.collection(COLLECTIONS.PATIENT_VIOLATION).add({
          data: {
            violation_id: genBigIntId() + i,
            patient_id: Number(patient_id),
            order_no: null,
            hospital_id,
            rule_id: rule.rule_id,
            violation_type: 'no_show',
            violation_reason: isTrigger
              ? `周期内未按时就诊记为爽约（第 ${i} 次，超过上限 ${limit} 次触发拉黑）`
              : `历史未按时就诊记录 #${i}`,
            violation_status: 'confirmed',
            occurred_at: occ,
            is_blacklisted: isTrigger,
            blacklist_scope: isTrigger ? scope : null,
            blacklist_reason: isTrigger ? `周期内爽约已达 ${totalSeed} 次（超过上限 ${limit} 次），限制线上预约 ${durationDays} 天` : null,
            blacklist_start_at: isTrigger ? nowIso : null,
            blacklist_end_at: isTrigger ? endIso : null,
            released_at: null,
            created_at: occ,
            user_id: null,
            violation_subject: 'patient'
          }
        });
      }));
      return ok(
        { seeded: totalSeed, triggered_blacklist: totalSeed > limit, blacklist_end_at: endIso },
        totalSeed > limit
          ? `已预置 ${totalSeed} 次爽约记录并立即触发黑名单（限制线上预约 ${durationDays} 天，截至 ${endIso.slice(0, 10)}）。现在去挂号即可演示黑名单拦截，演示完点「取消/清空爽约」即可恢复！`
          : `已预置 ${totalSeed} 条有效爽约记录。`
      );
    }

    return fail('暂不支持该操作，请稍后再试。');
  } catch (err) {
    console.error('appointmentService error:', err);
    return fail('预约服务暂时繁忙，请稍后重试。', 500);
  }
};
