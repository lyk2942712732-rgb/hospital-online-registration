const { callCloud, formatShortDateTime } = require('../../utils/api');
const { APPOINTMENT_STATUS_MAP } = require('../../utils/constants');

const SCHEMA = [
  {
    key: 'hisVerifyMode',
    label: '1. HIS 身份核验模式',
    options: [
      { value: 'normal', label: '正常核验通过' },
      { value: 'fail', label: '模拟核验不通过' }
    ]
  },
  {
    key: 'hisLockMode',
    label: '2. HIS 预付锁号模式',
    options: [
      { value: 'normal', label: '正常锁号成功' },
      { value: 'fail', label: '模拟明确锁号失败（号源已抢空）' },
      { value: 'timeout_then_success', label: '模拟锁号超时（查单复用原业务号成功）' }
    ]
  },
  {
    key: 'payMode',
    label: '3. 模拟支付网关模式',
    options: [
      { value: 'normal', label: '正常扣款并合法签名回调' },
      { value: 'unknown', label: '模拟回调丢失/结果不明（需主动查单）' },
      { value: 'tampered_sig', label: '模拟篡改签名（测试回调验签拦截）' },
      { value: 'timeout_unpaid', label: '支付到期核对：查明未付→关单释号' },
      { value: 'timeout_paid', label: '支付到期核对：查明已付→继续HIS确认' },
      { value: 'timeout_still_unknown', label: '支付到期核对：仍不明→保持核对中' }
    ]
  },
  {
    key: 'hisConfirmMode',
    label: '4. HIS 挂号确认模式',
    options: [
      { value: 'normal', label: '正常确认挂号并生成凭证' },
      { value: 'fail', label: '模拟挂号失败（已付款自动触发异常退款）' },
      { value: 'timeout_then_success', label: '模拟确认超时（查单复用原业务号成功）' }
    ]
  },
  {
    key: 'hisCancelMode',
    label: '5. HIS 退号取消模式',
    options: [
      { value: 'normal', label: '正常确认退号成功' },
      { value: 'reject', label: '模拟HIS明确拒绝退号（保留原预约）' },
      { value: 'timeout_then_success', label: '模拟退号超时（保持取消处理中，查单成功）' }
    ]
  },
  {
    key: 'refundMode',
    label: '6. 模拟退款网关模式',
    options: [
      { value: 'normal', label: '正常退款成功到账' },
      { value: 'exception_then_retry_ok', label: '首次退款异常，沿用原单号重试即成功' },
      { value: 'exception', label: '持续退款异常（需切回正常后再重试）' },
      { value: 'timeout_then_success', label: '模拟退款超时处理中（查单即到账）' }
    ]
  }
];

const SCHEDULE_DIRECT_URL =
  '/pages/schedule/schedule?hospital_id=HOSP_ZJ_ZY1&campus_id=CAMP_QC&department_id=DEPT_CARDIO' +
  '&department_name=' + encodeURIComponent('心血管内科') +
  '&hospital_name=' + encodeURIComponent('浙江大学医学院附属第一医院') +
  '&campus_name=' + encodeURIComponent('庆春院区');

const FEATURE_GROUPS = [
  {
    groupTitle: '1.0 身份核验与号源查询（5项）',
    items: [
      { code: '1.1', name: '就诊人管理', desc: '本人与亲友代办绑定、8种国际/港澳台证件', target: '/pages/patients/patients', isTab: false },
      { code: '1.2', name: '就诊人身份核验', desc: '直达实名核验表单，提交医院HIS核验并留痕', target: '/pages/patients/patients?openForm=1', isTab: false },
      { code: '1.3', name: '医院科室医生查询', desc: '浙江11地市15院筛选、疾病智能导诊检索', target: '/pages/home/home', isTab: true },
      { code: '1.4', name: '排班号源查询', desc: '直达未来14天两周排班表、余量与费用', target: SCHEDULE_DIRECT_URL, isTab: false },
      { code: '1.5', name: '预约号源选择', desc: '直达多点执业医生主页切换医院并选号', target: '/pages/doctor/doctor?doctor_id=10001', isTab: false }
    ]
  },
  {
    groupTitle: '2.0 预约挂号处理（6项）',
    items: [
      { code: '2.1', name: '预约信息确认', desc: '自动带入可约号源直达确认页（就诊人/规则）', target: '__CONFIRM__', isTab: false },
      { code: '2.2', name: '预约校验与建单', desc: '直达确认页演示授权/黑名单/同科防重校验', target: '__CONFIRM__', isTab: false },
      { code: '2.3', name: '号源锁定与释放', desc: '直达待支付订单看倒计时、付款前取消释放号源', target: '__ORDER_PENDING__', isTab: false },
      { code: '2.4', name: '挂号确认与结果核对', desc: '演示控制区切确认超时/失败，或查确认中订单', target: '__CONTROL__', isTab: false },
      { code: '2.5', name: '预约结果与凭证处理', desc: '直达已预约订单查看21×21电子就诊码与取号密码', target: '__ORDER_BOOKED__', isTab: false },
      { code: '2.6', name: '预约记录查询', desc: '直达「我的预约」全状态订单列表与详情时间线', target: '__ORDERS_ALL__', isTab: false }
    ]
  },
  {
    groupTitle: '3.0 支付处理（4项）',
    items: [
      { code: '3.1', name: '支付资料校验', desc: '直达待支付订单并展开收银台核对金额与归属', target: '__ORDER_PENDING_PAY__', isTab: false },
      { code: '3.2', name: '支付单创建与关闭', desc: '直达待支付订单演示建单、取消或超时关单', target: '__ORDER_PENDING__', isTab: false },
      { code: '3.3', name: '支付结果核验', desc: '直达接口日志查看 F22 回调验签与金额核对', target: '__LOGS__', isTab: false },
      { code: '3.4', name: '支付结果记录与查询', desc: '直达资金流水「支付记录」标签页', target: '/pages/transactions/transactions?tab=pay', isTab: false }
    ]
  },
  {
    groupTitle: '4.0 取消预约处理（4项）',
    items: [
      { code: '4.1', name: '取消申请校验', desc: '直达已预约订单并展开取消弹窗核定截止时间/比例', target: '__ORDER_BOOKED_CANCEL__', isTab: false },
      { code: '4.2', name: '请求医院退号与查单', desc: '直达退号处理中订单，或在演示控制切退号故障', target: '__ORDER_CANCEL_PENDING__', isTab: false },
      { code: '4.3', name: '取消结果记录与反馈', desc: '直达已取消订单查看凭证红色「已撤销」印章', target: '__ORDER_CANCELLED__', isTab: false },
      { code: '4.4', name: '取消退款发起', desc: '直达已取消订单查看退号后自动生成的退款单', target: '__ORDER_CANCELLED__', isTab: false }
    ]
  },
  {
    groupTitle: '5.0 退款处理（4项）',
    items: [
      { code: '5.1', name: '退款依据与金额核验', desc: '直达资金流水「退款记录」核对原支付与退费', target: '/pages/transactions/transactions?tab=refund', isTab: false },
      { code: '5.2', name: '退款申请与重试', desc: '直达含退款单的订单详情，支持沿用原单重试', target: '__ORDER_REFUND__', isTab: false },
      { code: '5.3', name: '退款结果核验', desc: '直达接口日志查看 F35 退款回调验签与到账', target: '__LOGS__', isTab: false },
      { code: '5.4', name: '退款结果记录与查询', desc: '直达资金流水「退款记录」汇总与状态追踪', target: '/pages/transactions/transactions?tab=refund', isTab: false }
    ]
  },
  {
    groupTitle: '6.0 公共能力（5项）',
    items: [
      { code: '6.1', name: '登录与权限校验', desc: '直达个人中心查看微信OAuth账户、管理员权限与多语言', target: '/pages/profile/profile', isTab: true },
      { code: '6.2', name: '业务规则与状态校验', desc: '管理员直达医院业务规则15字段版本化管理页', target: '__RULES__', isTab: false },
      { code: '6.3', name: '业务请求防重', desc: '直达预约确认页查看实时防重请求流水号', target: '__CONFIRM__', isTab: false },
      { code: '6.4', name: '外部回调验签', desc: '直达接口日志查看签名核验流水（支持篡改拦截）', target: '__LOGS__', isTab: false },
      { code: '6.5', name: '业务结果通知', desc: '直达消息通知查看站内信（含已读）与短信凭证', target: '/pages/messages/messages', isTab: true }
    ]
  }
];

function buildStateMachineView(order) {
  if (!order) return { bookingSmNodes: [], cancelRefundSmNodes: [] };
  const st = order.appointment_status;
  const rf = order.refund_summary ? order.refund_summary.refund_status : '';

  const bookingSmNodes = [
    { key: 'validating', label: '待校验', tone: 'info', active: st === 'validating' },
    { key: 'locking', label: '待锁号', tone: 'warn', active: st === 'locking' },
    { key: 'pending_payment', label: '待支付', tone: 'warn', active: st === 'pending_payment' },
    { key: 'payment_checking', label: '到期核对中', tone: 'warn', active: st === 'payment_checking' },
    { key: 'confirming', label: '待医院确认', tone: 'info', active: st === 'confirming' },
    { key: 'booked', label: '预约成功', tone: 'ok', active: ['booked', 'checked_in', 'in_consultation', 'completed'].includes(st) },
    { key: 'booking_failed', label: '预约失败', tone: 'err', active: st === 'booking_failed' },
    { key: 'closed', label: '已关闭', tone: 'muted', active: st === 'closed' }
  ];

  const cancelRefundSmNodes = [
    { key: 'cancel_pending', label: '取消处理中', tone: 'warn', active: st === 'cancel_pending' },
    { key: 'cancelled', label: '已取消', tone: 'muted', active: st === 'cancelled' },
    { key: 'no_refund', label: '无需退款', tone: 'muted', active: st === 'cancelled' && !rf },
    { key: 'rf_proc', label: '退款处理中', tone: 'info', active: rf === 'processing' || rf === 'requested' },
    { key: 'rf_ok', label: '已退款', tone: 'ok', active: rf === 'succeeded' },
    { key: 'rf_err', label: '退款异常', tone: 'err', active: rf === 'exception' || rf === 'failed' }
  ];

  return { bookingSmNodes, cancelRefundSmNodes };
}

Page({
  data: {
    activeTab: 'control',
    configItems: [],
    patients: [],
    patIndex: 0,
    orders: [],
    orderIndex: 0,
    currentOrder: null,
    bookingSmNodes: [],
    cancelRefundSmNodes: [],
    violations: [],
    featureGroups: FEATURE_GROUPS,
    flowLogs: []
  },

  onShow() {
    this.loadAll();
  },

  onSwitchTab(e) {
    const tab = e.currentTarget.dataset.tab;
    this.setData({ activeTab: tab });
    if (tab === 'logs') this.loadFlowLogs();
  },

  async loadFlowLogs() {
    try {
      const res = await callCloud('mockGateway', 'listFlowLogs');
      const list = (res.data.list || []).map(x => ({
        ...x,
        timeText: formatShortDateTime(x.created_at).slice(11)
      }));
      this.setData({ flowLogs: list });
    } catch (e) {
      console.error(e);
    }
  },

  async onClearFlowLogs() {
    try {
      await callCloud('mockGateway', 'clearFlowLogs', {}, { showLoading: true });
      this.setData({ flowLogs: [] });
      wx.showToast({ title: '日志已清空', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  async loadAll() {
    try {
      const [cfgRes, patRes, violRes, ordRes, logRes] = await Promise.all([
        callCloud('mockGateway', 'getDebugConfig'),
        callCloud('patientService', 'listPatients'),
        callCloud('patientService', 'listViolations'),
        callCloud('appointmentService', 'listOrders', { statusGroup: 'all' }),
        callCloud('mockGateway', 'listFlowLogs')
      ]);
      const cfg = cfgRes.data || {};
      const configItems = SCHEMA.map(item => {
        const val = cfg[item.key] || 'normal';
        const idx = Math.max(0, item.options.findIndex(o => o.value === val));
        return { ...item, selectedIndex: idx, selectedValue: val };
      });
      const violations = (violRes.data.list || []).map(v => ({
        ...v,
        occurredText: formatShortDateTime(v.occurred_at),
        endDate: v.blacklist_end_at ? String(v.blacklist_end_at).slice(0, 10) : ''
      }));
      const orders = (ordRes.data.list || []).slice(0, 20).map(o => {
        const stText = (APPOINTMENT_STATUS_MAP[o.appointment_status] && APPOINTMENT_STATUS_MAP[o.appointment_status].text) || o.appointment_status;
        return {
          ...o,
          displayLabel: `${o.order_no.slice(-8)} · ${o.hospital_name.slice(0, 6)} · ${o.patient_name} [${stText}]`
        };
      });
      const orderIdx = Math.min(this.data.orderIndex, Math.max(0, orders.length - 1));
      const curOrd = orders[orderIdx] || null;
      const sm = buildStateMachineView(curOrd);
      const flowLogs = (logRes.data.list || []).map(x => ({
        ...x,
        timeText: formatShortDateTime(x.created_at).slice(11)
      }));

      this.setData({
        configItems,
        patients: patRes.data.list || [],
        violations,
        orders,
        orderIndex: orderIdx,
        currentOrder: curOrd,
        bookingSmNodes: sm.bookingSmNodes,
        cancelRefundSmNodes: sm.cancelRefundSmNodes,
        flowLogs
      });
    } catch (err) {
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  onOrderChange(e) {
    const idx = Number(e.detail.value);
    const curOrd = this.data.orders[idx] || null;
    const sm = buildStateMachineView(curOrd);
    this.setData({
      orderIndex: idx,
      currentOrder: curOrd,
      bookingSmNodes: sm.bookingSmNodes,
      cancelRefundSmNodes: sm.cancelRefundSmNodes
    });
  },

  goCurrentOrder() {
    if (!this.data.currentOrder) return;
    wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${this.data.currentOrder.order_no}` });
  },

  async onJumpFeature(e) {
    const { target, tab } = e.currentTarget.dataset;
    const orders = this.data.orders || [];

    if (target === '__LOGS__') {
      this.setData({ activeTab: 'logs' });
      this.loadFlowLogs();
      return;
    }

    if (target === '__CONTROL__') {
      const cfmOrd = orders.find(o => o.appointment_status === 'confirming');
      if (cfmOrd) {
        wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${cfmOrd.order_no}` });
        return;
      }
      this.setData({ activeTab: 'control' });
      wx.showToast({ title: '已切至演示控制与状态机', icon: 'none' });
      return;
    }

    if (target === '__CONFIRM__') {
      try {
        const res = await callCloud('resourceService', 'getSchedules', {
          hospital_id: 'HOSP_ZJ_ZY1',
          campus_id: 'CAMP_QC',
          department_id: 'DEPT_CARDIO'
        }, { showLoading: true, loadingTitle: '加载可约号源...' });
        const slot = (res.data && res.data.schedules || []).find(s => !s.is_expired && s.source_status === 'available' && s.remaining_count > 0);
        if (slot) {
          getApp().globalData.bookingDraft = slot;
          wx.navigateTo({ url: '/pages/confirm/confirm' });
          return;
        }
      } catch (err) {}
      wx.navigateTo({ url: SCHEDULE_DIRECT_URL });
      return;
    }

    if (target === '__ORDER_PENDING__' || target === '__ORDER_PENDING_PAY__') {
      const ord = orders.find(o => ['pending_payment', 'payment_checking', 'locking'].includes(o.appointment_status));
      if (ord) {
        const q = target === '__ORDER_PENDING_PAY__' && ord.appointment_status === 'pending_payment' ? '&openPay=1' : '';
        wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${ord.order_no}${q}` });
        return;
      }
      getApp().globalData.ordersTabTarget = 'pending';
      wx.switchTab({ url: '/pages/orders/orders' });
      wx.showToast({ title: '当前无待支付订单，可先预约预付医院', icon: 'none' });
      return;
    }

    if (target === '__ORDER_BOOKED__' || target === '__ORDER_BOOKED_CANCEL__') {
      const ord = orders.find(o => o.appointment_status === 'booked');
      if (ord) {
        const q = target === '__ORDER_BOOKED_CANCEL__' ? '&openCancel=1' : '';
        wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${ord.order_no}${q}` });
        return;
      }
      getApp().globalData.ordersTabTarget = 'booked';
      wx.switchTab({ url: '/pages/orders/orders' });
      wx.showToast({ title: '当前无待就诊订单，可先完成一笔预约', icon: 'none' });
      return;
    }

    if (target === '__ORDER_CANCEL_PENDING__') {
      const ord = orders.find(o => o.appointment_status === 'cancel_pending');
      if (ord) {
        wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${ord.order_no}` });
        return;
      }
      this.setData({ activeTab: 'control' });
      wx.showToast({ title: '可在演示控制开启「退号超时/拒绝」演示', icon: 'none' });
      return;
    }

    if (target === '__ORDER_CANCELLED__') {
      const ord = orders.find(o => o.appointment_status === 'cancelled');
      if (ord) {
        wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${ord.order_no}` });
        return;
      }
      getApp().globalData.ordersTabTarget = 'done';
      wx.switchTab({ url: '/pages/orders/orders' });
      wx.showToast({ title: '暂无已取消订单，可先对已预约订单退号', icon: 'none' });
      return;
    }

    if (target === '__ORDER_REFUND__') {
      const ord = orders.find(o => Boolean(o.refund_summary));
      if (ord) {
        wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${ord.order_no}` });
        return;
      }
      getApp().globalData.ordersTabTarget = 'refund';
      wx.switchTab({ url: '/pages/orders/orders' });
      wx.showToast({ title: '暂无退款关联订单', icon: 'none' });
      return;
    }

    if (target === '__ORDERS_ALL__') {
      getApp().globalData.ordersTabTarget = 'all';
      wx.switchTab({ url: '/pages/orders/orders' });
      return;
    }

    if (target === '__RULES__') {
      const acc = getApp().globalData.account;
      if (acc && (acc.account_role === 'admin' || Number(acc.user_id) === 1797236345928623)) {
        wx.navigateTo({ url: '/pages/adminRules/adminRules' });
      } else {
        wx.navigateTo({ url: '/pages/hospital/hospital?hospital_id=HOSP_ZJ_ZY1' });
      }
      return;
    }

    if (tab) {
      wx.switchTab({ url: target });
    } else {
      wx.navigateTo({ url: target });
    }
  },

  async onConfigChange(e) {
    const key = e.currentTarget.dataset.key;
    const itemIdx = Number(e.currentTarget.dataset.idx);
    const optIdx = Number(e.detail.value);
    const val = this.data.configItems[itemIdx].options[optIdx].value;
    try {
      await callCloud('mockGateway', 'setDebugConfig', { [key]: val }, { showLoading: true });
      wx.showToast({ title: '模拟模式已切换', icon: 'success' });
      this.loadAll();
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  async onResetAllNormal() {
    try {
      await callCloud('mockGateway', 'setDebugConfig', {
        hisVerifyMode: 'normal',
        hisLockMode: 'normal',
        hisConfirmMode: 'normal',
        payMode: 'normal',
        hisCancelMode: 'normal',
        refundMode: 'normal'
      }, { showLoading: true });
      wx.showToast({ title: '已全部恢复正常', icon: 'success' });
      this.loadAll();
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  async onSimDeadlineCheck() {
    const ord = this.data.currentOrder;
    if (!ord) return;
    try {
      const res = await callCloud('paymentRefundService', 'triggerDeadlineCheck', {
        order_no: ord.order_no
      }, { showLoading: true, loadingTitle: '执行支付到期核对...' });
      wx.showModal({ title: '支付到期核对结果', content: res.message || '核对完成', showCancel: false });
      this.loadAll();
    } catch (err) {
      wx.showModal({ title: '核对提示', content: err.message, showCancel: false });
    }
  },

  async onSimVisit(e) {
    const ord = this.data.currentOrder;
    const st = e.currentTarget.dataset.st;
    if (!ord) return;
    try {
      const res = await callCloud('appointmentService', 'simulateVisitProgress', {
        order_no: ord.order_no,
        target_status: st
      }, { showLoading: true, loadingTitle: 'Mock HIS 推送中...' });
      const viol = res.data && res.data.violation;
      const tip = viol && viol.is_blacklisted
        ? `爽约已记录且超过上限，已自动触发黑名单限制（截至 ${viol.blacklist_end_at.slice(0, 10)}）！`
        : (res.message || '状态已更新');
      wx.showModal({ title: 'HIS就诊状态推送结果', content: tip, showCancel: false });
      this.loadAll();
    } catch (err) {
      wx.showModal({ title: '提示', content: err.message, showCancel: false });
    }
  },

  onPatChange(e) { this.setData({ patIndex: Number(e.detail.value) }); },

  async onSeedThreeNoShows() {
    const pat = this.data.patients[this.data.patIndex];
    if (!pat) return;
    try {
      const res = await callCloud('appointmentService', 'seedDemoThreeNoShows', {
        patient_id: pat.patient_id,
        hospital_id: 'HOSP_ZJ_ZY1',
        count: 4
      }, { showLoading: true, loadingTitle: '正在预置4次爽约并触发拉黑...' });
      wx.showModal({ title: '已预置4次爽约并拉黑', content: res.message, showCancel: false });
      this.loadAll();
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  async onReleaseBlacklist(e) {
    const vid = e.currentTarget.dataset.vid;
    try {
      await callCloud('patientService', 'releaseBlacklistDemo', { violation_id: vid }, { showLoading: true });
      wx.showToast({ title: '已提前解除限制', icon: 'success' });
      this.loadAll();
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  async onClearViolations() {
    const pat = this.data.patients[this.data.patIndex];
    if (!pat) return;
    try {
      const res = await callCloud('patientService', 'clearViolationsDemo', {
        patient_id: pat.patient_id
      }, { showLoading: true, loadingTitle: '正在清空爽约记录...' });
      wx.showToast({ title: '已清空违约记录', icon: 'success' });
      if (res && res.message) {
        wx.showModal({ title: '已恢复正常状态', content: res.message, showCancel: false });
      }
      this.loadAll();
    } catch (err) {
      wx.showToast({ title: err.message || '清空失败', icon: 'none' });
    }
  },

  async onDeleteViolation(e) {
    const vid = e.currentTarget.dataset.vid;
    try {
      await callCloud('patientService', 'deleteViolationDemo', { violation_id: vid }, { showLoading: true });
      wx.showToast({ title: '已撤销该记录', icon: 'success' });
      this.loadAll();
    } catch (err) {
      wx.showToast({ title: err.message || '撤销失败', icon: 'none' });
    }
  },

  async onSyncFromHis() {
    try {
      wx.showLoading({ title: '同步医院与医生副本...', mask: true });
      const catRes = await callCloud('seedInit', 'syncPlatformCatalogOnly', {});
      const chunks = (catRes.data && catRes.data.chunks) || [];
      let schTotal = 0;
      const chunkResults = await Promise.all(
        chunks.map(ids => callCloud('seedInit', 'syncPlatformScheduleChunk', { hospital_ids: ids }))
      );
      chunkResults.forEach(r => { schTotal += (r.data && r.data.schedulesSynced) || 0; });
      wx.hideLoading();
      const c = (catRes.data && catRes.data.counts) || {};
      wx.showModal({
        title: 'HIS 同步完成（F38）',
        content: `已同步 ${c.hospitals || 0} 家医院、${c.departments || 0} 个科室、${c.doctors || 0} 位医生及 ${schTotal} 条最新排班副本。`,
        showCancel: false
      });
    } catch (err) {
      wx.hideLoading();
      wx.showModal({ title: '同步提示', content: err.message, showCancel: false });
    }
  },

  async onHisMutateSchedule(e) {
    const mode = e.currentTarget.dataset.mode;
    try {
      const res = await callCloud('mockGateway', 'hisMutateScheduleDemo', {
        hospital_id: 'HOSP_ZJ_ZY1',
        mode
      }, { showLoading: true, loadingTitle: 'HIS 院内变更中...' });
      wx.showModal({
        title: 'Mock HIS 院端已变更',
        content: `${res.message}。\n\n提示：此时仅医院 HIS 内部已变，您可点击上方「从 Mock HIS 同步」或直接打开浙大一院心内科排班页查看平台副本自动刷新！`,
        showCancel: false
      });
    } catch (err) {
      wx.showModal({ title: '提示', content: err.message, showCancel: false });
    }
  },

  async onQuickCreateDemoPatient() {
    const hasSelf = this.data.patients.some(p => p.relationship_type === 'self');
    const payload = !hasSelf ? {
      patient_name: '林思远',
      nationality_code: 'CHN',
      sex: 'male',
      birth_date: '2001-05-18',
      document_type: 'identity_card',
      document_number: '330106200105181234',
      contact_mobile: '13800138001',
      relationship_type: 'self',
      default_flag: true,
      guardian_authorized: true
    } : {
      patient_name: '王秀兰',
      nationality_code: 'CHN',
      sex: 'female',
      birth_date: '1972-10-08',
      document_type: 'identity_card',
      document_number: '33010619721008452X',
      contact_mobile: '13900139002',
      relationship_type: 'parent',
      default_flag: false,
      guardian_authorized: true
    };
    try {
      await callCloud('patientService', 'addPatient', payload, { showLoading: true, loadingTitle: '创建并核验演示就诊人...' });
      wx.showToast({ title: `已添加 ${payload.patient_name}`, icon: 'success' });
      this.loadAll();
    } catch (err) {
      wx.showModal({ title: '提示', content: err.message, showCancel: false });
    }
  },

  onForceReinit() {
    wx.showModal({
      title: '重置院端医疗数据',
      content: '将重新初始化全省15家医院、124个科室、259位医生、业务规则与未来14天排班号源，确认继续？',
      success: async (m) => {
        if (!m.confirm) return;
        try {
          wx.showLoading({ title: '重建医院与医生目录...', mask: true });
          const catRes = await callCloud('seedInit', 'initCatalog', { forceReset: true });
          const chunks = (catRes.data && catRes.data.chunks) || [];
          wx.showLoading({ title: '分片写入14天号源...', mask: true });
          await Promise.all(
            chunks.map(ids => callCloud('seedInit', 'syncScheduleChunk', { hospital_ids: ids }))
          );
          wx.hideLoading();
          wx.showToast({ title: '重置成功', icon: 'success' });
        } catch (err) {
          wx.hideLoading();
          wx.showToast({ title: err.message, icon: 'none' });
        }
      }
    });
  }
});
