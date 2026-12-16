// app.js
const { ENV_ID } = require('./utils/api');
const { getLang } = require('./utils/i18n');

App({
  onLaunch: function () {
    this.globalData = {
      env: ENV_ID,
      account: null,
      selectedPatient: null,
      bookingDraft: null,
      selectedCity: '全部城市',
      lang: getLang(),
      initialized: false
    };

    if (!wx.cloud) {
      console.error('请使用 2.2.3 或以上的基础库以使用云能力');
    } else {
      wx.cloud.init({
        env: this.globalData.env,
        traceUser: true
      });
    }
  },

  onPageNotFound: function () {
    wx.switchTab({ url: '/pages/home/home' });
  }
});
