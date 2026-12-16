const { callCloud, formatDateTime, formatShortDateTime } = require('../../utils/api');
const { APPOINTMENT_STATUS_MAP, PAYMENT_STATUS_MAP, REFUND_STATUS_MAP } = require('../../utils/constants');

// 生成带 3 个标准定位角的 21x21 就诊码矩阵（借鉴 Claude 原型，视觉更逼真）
function buildQr21(seedStr) {
  const N = 21;
  let hash = 2166136261;
  const s = String(seedStr || '000000');
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const zones = [[0, 0], [N - 7, 0], [0, N - 7]];
  const finder = (x, y) => {
    for (const [zx, zy] of zones) {
      const i = x - zx;
      const j = y - zy;
      if (i >= -1 && i <= 7 && j >= -1 && j <= 7) {
        if (i < 0 || j < 0 || i > 6 || j > 6) return 0;
        return (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4)) ? 1 : 0;
      }
    }
    return -1;
  };
  let a = hash >>> 0;
  const nextRand = () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const cells = [];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const f = finder(x, y);
      cells.push(f === -1 ? (nextRand() < 0.48 ? 1 : 0) : f);
    }
  }
  return cells;
}

function buildFlowSteps(order, payments) {
  const labels = order.need_prepay ? ['校验', '锁号', '支付', '确认', '完成'] : ['校验', '确认', '完成'];
  const st = order.appointment_status;
  const paid = (payments || []).some(p => p.payment_status === 'paid');
  let curIdx = 0;
  let isErr = false;
  let allDone = false;

  if (['booked', 'checked_in', 'in_consultation', 'completed', 'cancelled', 'cancel_pending', 'no_show'].includes(st)) {
    allDone = true;
  } else if (order.need_prepay) {
    if (st === 'validating') curIdx = 0;
    else if (st === 'locking') curIdx = 1;
    else if (st === 'pending_payment' || st === 'payment_checking') curIdx = 2;
    else if (st === 'confirming') curIdx = 3;
    else if (st === 'closed') { curIdx = 2; isErr = true; }
    else if (st === 'booking_failed') { curIdx = paid ? 3 : 1; isErr = true; }
  } else {
    if (st === 'validating') curIdx = 0;
    else if (st === 'confirming') curIdx = 1;
    else if (st === 'booking_failed') { curIdx = 1; isErr = true; }
  }

  return labels.map((label, idx) => {
    let state = '';
    if (allDone || idx < curIdx) state = 'done';
    else if (idx === curIdx) state = isErr ? 'err' : 'cur';
    return { label, state };
  });
}

Page({
  data: {
    orderNo: '',
    order: null,
    meta: {},
    statusInfo: {},
    flowSteps: [],
    trioPayText: '到院缴费',
    trioPayColor: '#8C8C8C',
    trioRefundText: '—',
    trioRefundColor: '#8C8C8C',
    countdownText: '',
    countdownExpired: false,
    isPastCancelDeadline: false,
    credentialValid: false,
    credential: null,
    qrCells: [],
    payments: [],
    refunds: [],
    timeline: [],
    notifications: [],
    paymentDeadlineText: '',
    cancelDeadlineText: '',
    credentialValidUntilText: '',
    createdAtText: '',
    visitRangeText: '',
    expectedTimeShort: '',
    showPayModal: false,
    payMethod: 'balance',
    paying: false,
    showCancelSheet: false,
    cancelReasons: ['个人行程变更', '病情已好转', '挂错科室或医生', '重复预约', '其他原因'],
    selectedCancelReason: '个人行程变更',
    expectedRefundText: '无需退款',
    cancelling: false
  },

  _timer: null,
  _autoDeadlineChecked: false,
  _autoOpenSheet: '',

  onLoad(options) {
    this._autoOpenSheet = options.openCancel === '1' ? 'cancel' : (options.openPay === '1' ? 'pay' : '');
    this.setData({ orderNo: options.order_no || '' });
    this.loadDetail();
  },

  onUnload() {
    this.stopCountdown();
  },

  onHide() {
    this.stopCountdown();
  },

  onShow() {
    if (this.data.order && this.data.order.appointment_status === 'pending_payment') {
      this.startCountdown(this.data.order.payment_deadline_at);
    }
  },

  stopCountdown() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  },

  startCountdown(deadlineIso) {
    this.stopCountdown();
    if (!deadlineIso) return;
    const tick = () => {
      const diffSec = Math.max(0, Math.floor((new Date(deadlineIso).getTime() - Date.now()) / 1000));
      const mm = String(Math.floor(diffSec / 60)).padStart(2, '0');
      const ss = String(diffSec % 60).padStart(2, '0');
      this.setData({
        countdownText: diffSec > 0 ? `${mm}:${ss}` : '已到期',
        countdownExpired: diffSec <= 0
      });
      if (diffSec <= 0) {
        this.stopCountdown();
        this.autoTriggerDeadlineCheck();
      }
    };
    tick();
    this._timer = setInterval(tick, 1000);
  },

  async autoTriggerDeadlineCheck() {
    if (this._autoDeadlineChecked) return;
    if (!this.data.order || this.data.order.appointment_status !== 'pending_payment') return;
    this._autoDeadlineChecked = true;
    try {
      await callCloud('paymentRefundService', 'triggerDeadlineCheck', {
        order_no: this.data.orderNo
      });
      await this.loadDetail();
    } catch (e) {
      // 超时自动核对静默容错，用户仍可手动刷新
    }
  },

  async onPullDownRefresh() {
    await this.loadDetail();
    wx.stopPullDownRefresh();
  },

  async loadDetail() {
    try {
      const res = await callCloud('appointmentService', 'getOrderDetail', {
        order_no: this.data.orderNo
      });
      const { order, meta, credential_valid, credential, payments = [], refunds = [], notifications = [], timeline = [] } = res.data;
      const statusInfo = APPOINTMENT_STATUS_MAP[order.appointment_status] || { text: order.appointment_status, color: '#646A73', bg: '#F0F2F5' };
      const reasonMap = {
        booking_failed: '已付款但挂号失败（自动全额退款）',
        cancelled: '取消预约退号退款',
        closed_late_payment: '关闭后延迟扣款退款'
      };

      const latestPay = payments[0] || null;
      const latestRef = refunds[0] || null;
      const payStInfo = latestPay ? PAYMENT_STATUS_MAP[latestPay.payment_status] : null;
      const refStInfo = latestRef ? REFUND_STATUS_MAP[latestRef.refund_status] : null;

      // 预计取消退款金额计算
      const paidTotal = payments.filter(p => p.payment_status === 'paid').reduce((s, p) => s + Number(p.paid_amount || p.amount || 0), 0);
      const rule = (meta && meta.bookingRule) || { refund_allowed: true, refund_ratio: 1 };
      let expectedRefundText = '线上未收费，无需退款';
      if (paidTotal > 0) {
        const est = rule.refund_allowed ? Math.round(paidTotal * Number(rule.refund_ratio || 0) * 100) / 100 : 0;
        expectedRefundText = est > 0 ? `¥${est.toFixed(2)}（退费比例 ${Math.round(Number(rule.refund_ratio || 1) * 100)}%）` : '按医院规则不可退费';
      }

      this.setData({
        order,
        meta,
        statusInfo,
        flowSteps: buildFlowSteps(order, payments),
        trioPayText: !order.need_prepay ? '到院缴费' : ((payStInfo && payStInfo.text) || '未建支付单'),
        trioPayColor: !order.need_prepay ? '#646A73' : ((payStInfo && payStInfo.color) || '#646A73'),
        trioRefundText: latestRef ? ((refStInfo && refStInfo.text) || latestRef.refund_status) : (order.appointment_status === 'cancelled' ? '无需退款' : '—'),
        trioRefundColor: latestRef ? ((refStInfo && refStInfo.color) || '#646A73') : '#8C8C8C',
        credentialValid: credential_valid,
        credential,
        qrCells: credential ? buildQr21(credential.his_registration_id + credential.pickup_code) : [],
        payments: payments.map(p => ({
          ...p,
          statusText: (PAYMENT_STATUS_MAP[p.payment_status] && PAYMENT_STATUS_MAP[p.payment_status].text) || p.payment_status,
          statusColor: (PAYMENT_STATUS_MAP[p.payment_status] && PAYMENT_STATUS_MAP[p.payment_status].color) || '#646A73',
          paidAtText: formatDateTime(p.paid_at)
        })),
        refunds: refunds.map(r => ({
          ...r,
          statusText: (REFUND_STATUS_MAP[r.refund_status] && REFUND_STATUS_MAP[r.refund_status].text) || r.refund_status,
          statusColor: (REFUND_STATUS_MAP[r.refund_status] && REFUND_STATUS_MAP[r.refund_status].color) || '#646A73',
          reasonText: reasonMap[r.refund_reason] || r.refund_reason,
          completedAtText: r.completed_at ? formatDateTime(r.completed_at) : ''
        })),
        timeline: timeline.map(t => ({ ...t, timeText: formatDateTime(t.time) })),
        notifications: notifications.map(n => ({
          ...n,
          sentAtText: formatShortDateTime(n.sent_at || n.created_at)
        })),
        paymentDeadlineText: formatShortDateTime(order.payment_deadline_at),
        cancelDeadlineText: formatShortDateTime(order.cancel_deadline_at),
        credentialValidUntilText: formatShortDateTime(order.credential_valid_until),
        createdAtText: formatDateTime(order.created_at),
        visitRangeText: `${formatShortDateTime(order.visit_start_at).slice(11)}-${formatShortDateTime(order.visit_end_at).slice(11)}`,
        expectedTimeShort: credential && credential.expected_time ? String(credential.expected_time).slice(0, 5) : '--',
        expectedRefundText,
        isPastCancelDeadline: Boolean(order.cancel_deadline_at && Date.now() > new Date(order.cancel_deadline_at).getTime()),
        countdownExpired: Boolean(order.appointment_status === 'pending_payment' && order.payment_deadline_at && Date.now() >= new Date(order.payment_deadline_at).getTime())
      });

      if (order.appointment_status === 'pending_payment') {
        this.startCountdown(order.payment_deadline_at);
      } else {
        this.stopCountdown();
        this.setData({ countdownText: '', countdownExpired: false });
      }

      if (this._autoOpenSheet === 'cancel' && (order.appointment_status === 'booked' || order.appointment_status === 'pending_payment')) {
        this._autoOpenSheet = '';
        this.setData({ showCancelSheet: true });
      } else if (this._autoOpenSheet === 'pay' && order.appointment_status === 'pending_payment') {
        this._autoOpenSheet = '';
        this.setData({ showPayModal: true });
      }
    } catch (err) {
      wx.showToast({ title: err.message || '加载详情失败', icon: 'none' });
    }
  },

  openPayModal() { this.setData({ showPayModal: true }); },
  closePayModal() { this.setData({ showPayModal: false }); },
  onPickPayMethod(e) { this.setData({ payMethod: e.currentTarget.dataset.m }); },

  async onConfirmMockPay() {
    this.setData({ paying: true });
    try {
      const payOrder = this.data.payments[0];
      const res = await callCloud('paymentRefundService', 'submitMockPay', {
        order_no: this.data.orderNo,
        payment_request_no: payOrder ? payOrder.payment_request_no : undefined,
        payment_method: this.data.payMethod
      }, { showLoading: true, loadingTitle: '支付确认中...' });
      this.setData({ showPayModal: false });
      wx.showModal({ title: '支付结果', content: res.message || '处理完成', showCancel: false });
      await this.loadDetail();
    } catch (err) {
      wx.showModal({ title: '温馨提示', content: err.message || '支付未完成，请稍后重试。', showCancel: false });
      await this.loadDetail();
    } finally {
      this.setData({ paying: false });
    }
  },

  async onPollStatus() {
    try {
      const res = await callCloud('appointmentService', 'pollOrderStatus', {
        order_no: this.data.orderNo
      }, { showLoading: true, loadingTitle: '查询最新状态...' });
      wx.showModal({ title: '状态查询结果', content: res.message || '查询完成', showCancel: false });
      await this.loadDetail();
    } catch (err) {
      wx.showModal({ title: '温馨提示', content: err.message, showCancel: false });
      await this.loadDetail();
    }
  },

  openCancelSheet() { this.setData({ showCancelSheet: true }); },
  closeCancelSheet() { this.setData({ showCancelSheet: false }); },
  onPickCancelReason(e) { this.setData({ selectedCancelReason: e.currentTarget.dataset.reason }); },

  async onConfirmCancel() {
    this.setData({ cancelling: true });
    const isUnpaid = this.data.order && this.data.order.appointment_status === 'pending_payment';
    try {
      const res = await callCloud('appointmentService', 'cancelAppointment', {
        order_no: this.data.orderNo,
        cancel_reason: this.data.selectedCancelReason
      }, { showLoading: true, loadingTitle: isUnpaid ? '正在关闭订单并释放号源...' : '正在申请退号...' });
      this.setData({ showCancelSheet: false });
      wx.showModal({ title: isUnpaid ? '取消订单结果' : '取消预约结果', content: res.message || '已处理', showCancel: false });
      await this.loadDetail();
    } catch (err) {
      this.setData({ showCancelSheet: false });
      wx.showModal({ title: '温馨提示', content: err.message, showCancel: false });
      await this.loadDetail();
    } finally {
      this.setData({ cancelling: false });
    }
  },

  onRebookHospital() {
    const hid = this.data.order && this.data.order.hospital_id;
    if (!hid) return;
    wx.navigateTo({ url: `/pages/hospital/hospital?hospital_id=${hid}` });
  },

  async onRetryRefund(e) {
    const rno = e.currentTarget.dataset.rno;
    try {
      const res = await callCloud('paymentRefundService', 'retryOrQueryRefund', {
        refund_request_no: rno
      }, { showLoading: true, loadingTitle: '正在查询/重试退款...' });
      wx.showModal({ title: '退款处理结果', content: res.message || '已更新', showCancel: false });
      await this.loadDetail();
    } catch (err) {
      wx.showModal({ title: '温馨提示', content: err.message, showCancel: false });
      await this.loadDetail();
    }
  },

  noop() {}
});
