const { callCloud, formatShortDateTime } = require('../../utils/api');
const { APPOINTMENT_STATUS_MAP, PAYMENT_STATUS_MAP, REFUND_STATUS_MAP } = require('../../utils/constants');
const { getLang, getDict, applyTabBarLang } = require('../../utils/i18n');

Page({
  data: {
    t: getDict(),
    statusGroup: 'all',
    tabs: [
      { value: 'all', label: '全部' },
      { value: 'pending', label: '进行中' },
      { value: 'booked', label: '待就诊' },
      { value: 'refund', label: '退款' },
      { value: 'done', label: '已结束' }
    ],
    loading: true,
    orders: []
  },

  onShow() {
    const lang = getLang();
    const d = getDict(lang);
    applyTabBarLang(lang);
    wx.setNavigationBarTitle({ title: d.navOrders });
    this.setData({
      t: d,
      tabs: [
        { value: 'all', label: d.ordTabAll },
        { value: 'pending', label: d.ordTabPending },
        { value: 'booked', label: d.ordTabBooked },
        { value: 'refund', label: d.ordTabRefund },
        { value: 'done', label: d.ordTabDone }
      ]
    });
    const target = getApp().globalData.ordersTabTarget;
    if (target) {
      this.setData({ statusGroup: target });
      getApp().globalData.ordersTabTarget = null;
    }
    this.loadOrders();
  },

  async onPullDownRefresh() {
    await this.loadOrders();
    wx.stopPullDownRefresh();
  },

  onTabChange(e) {
    this.setData({ statusGroup: e.currentTarget.dataset.val });
    this.loadOrders();
  },

  async loadOrders() {
    this.setData({ loading: true });
    try {
      const res = await callCloud('appointmentService', 'listOrders', {
        statusGroup: this.data.statusGroup
      });
      const list = (res.data.list || []).map(o => {
        const statusInfo = APPOINTMENT_STATUS_MAP[o.appointment_status] || { text: o.appointment_status, color: '#646A73', bg: '#F0F2F5' };
        const payInfo = o.payment_summary ? PAYMENT_STATUS_MAP[o.payment_summary.payment_status] : null;
        const refInfo = o.refund_summary ? REFUND_STATUS_MAP[o.refund_summary.refund_status] : null;
        const startStr = formatShortDateTime(o.visit_start_at).slice(11);
        const endStr = formatShortDateTime(o.visit_end_at).slice(11);
        return {
          ...o,
          statusInfo,
          payStatusText: payInfo ? payInfo.text : '',
          refundStatusText: refInfo ? refInfo.text : '',
          visit_time_text: `${startStr}-${endStr}`
        };
      });
      this.setData({ loading: false, orders: list });
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  goDetail(e) {
    wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${e.currentTarget.dataset.no}` });
  },

  goHome() {
    wx.switchTab({ url: '/pages/home/home' });
  }
});
