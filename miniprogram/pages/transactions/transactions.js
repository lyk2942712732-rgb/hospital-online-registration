const { callCloud, formatShortDateTime } = require('../../utils/api');
const { PAYMENT_STATUS_MAP, REFUND_STATUS_MAP } = require('../../utils/constants');

Page({
  data: {
    loading: true,
    filterKind: 'all',
    allList: [],
    visibleList: [],
    totalPaidText: '0.00',
    totalRefundedText: '0.00'
  },

  onLoad(options) {
    if (options && ['all', 'pay', 'refund'].includes(options.tab)) {
      this.setData({ filterKind: options.tab });
    }
  },

  onShow() {
    this.loadData();
  },

  async onPullDownRefresh() {
    await this.loadData();
    wx.stopPullDownRefresh();
  },

  async loadData() {
    this.setData({ loading: true });
    try {
      const res = await callCloud('paymentRefundService', 'listTransactions');
      const { list = [], summary = {} } = res.data || {};
      const formatted = list.map(item => {
        const map = item.txn_kind === 'refund' ? REFUND_STATUS_MAP : PAYMENT_STATUS_MAP;
        const st = map[item.status] || { text: item.status, color: '#646A73' };
        return {
          ...item,
          amountText: Number(item.amount || 0).toFixed(2),
          statusText: st.text,
          statusColor: st.color,
          timeText: formatShortDateTime(item.time)
        };
      });
      this.setData({
        loading: false,
        allList: formatted,
        totalPaidText: Number(summary.totalPaid || 0).toFixed(2),
        totalRefundedText: Number(summary.totalRefunded || 0).toFixed(2)
      });
      this.applyFilter(this.data.filterKind, formatted);
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  onFilter(e) {
    const k = e.currentTarget.dataset.k;
    this.setData({ filterKind: k });
    this.applyFilter(k, this.data.allList);
  },

  applyFilter(kind, list) {
    const visible = kind === 'all' ? list : list.filter(x => x.txn_kind === kind);
    this.setData({ visibleList: visible });
  },

  goOrderDetail(e) {
    const no = e.currentTarget.dataset.no;
    if (!no) return;
    wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${no}` });
  }
});
