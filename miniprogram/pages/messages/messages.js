const { callCloud, formatShortDateTime } = require('../../utils/api');
const { getLang, getDict, applyTabBarLang } = require('../../utils/i18n');

Page({
  data: {
    t: getDict(),
    channel: 'in_app',
    loading: true,
    list: [],
    unreadCount: 0
  },

  onShow() {
    const lang = getLang();
    const d = getDict(lang);
    applyTabBarLang(lang);
    wx.setNavigationBarTitle({ title: d.navMessages });
    this.setData({ t: d });
    this.loadNotifications();
  },

  async onPullDownRefresh() {
    await this.loadNotifications();
    wx.stopPullDownRefresh();
  },

  onChannelChange(e) {
    this.setData({ channel: e.currentTarget.dataset.ch });
    this.loadNotifications();
  },

  async loadNotifications() {
    this.setData({ loading: true });
    try {
      const res = await callCloud('appointmentService', 'listNotifications', {
        channel: this.data.channel
      });
      const list = (res.data.list || []).map(n => ({
        ...n,
        sentAtText: formatShortDateTime(n.sent_at || n.created_at)
      }));
      this.setData({
        loading: false,
        list,
        unreadCount: res.data.unreadCount || 0
      });
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  async onMsgTap(e) {
    const item = e.currentTarget.dataset.item;
    if (item.channel === 'in_app' && !item.read_at) {
      try {
        await callCloud('appointmentService', 'markNotificationRead', {
          notification_id: item.notification_id
        });
      } catch (err) {
        console.error(err);
      }
    }
    wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${item.order_no}` });
  }
});
