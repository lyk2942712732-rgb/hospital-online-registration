const { callCloud } = require('../../utils/api');
const { LANG_OPTIONS, getLang, setLang, getDict, applyTabBarLang } = require('../../utils/i18n');

Page({
  data: {
    account: null,
    isAdmin: false,
    activePatientCount: 0,
    stats: {
      upcomingCount: 0,
      pendingPayCount: 0,
      refundActiveCount: 0
    },
    mobileInput: '',
    emailInput: '',
    langOptions: LANG_OPTIONS,
    langIndex: 0,
    t: getDict()
  },

  onShow() {
    this.syncLangUI(getLang());
    this.loadProfile();
  },

  syncLangUI(langCode) {
    const idx = Math.max(0, LANG_OPTIONS.findIndex(x => x.code === langCode));
    const dict = getDict(langCode);
    this.setData({ langIndex: idx, t: dict });
    applyTabBarLang(langCode);
    wx.setNavigationBarTitle({ title: dict.navProfile });
  },

  async loadProfile() {
    try {
      const [profRes, ordRes] = await Promise.all([
        callCloud('patientService', 'getProfile'),
        callCloud('appointmentService', 'listOrders', { statusGroup: 'all' })
      ]);
      const { account, is_admin, active_patient_count } = profRes.data;
      getApp().globalData.account = account;
      const serverLang = account.preferred_language || getLang();
      const applied = setLang(serverLang);
      const dict = getDict(applied);
      const langIdx = Math.max(0, LANG_OPTIONS.findIndex(x => x.code === applied));
      wx.setNavigationBarTitle({ title: dict.navProfile });

      this.setData({
        account,
        isAdmin: Boolean(is_admin),
        activePatientCount: active_patient_count || 0,
        stats: (ordRes.data && ordRes.data.stats) || this.data.stats,
        mobileInput: account.mobile || '',
        emailInput: account.email || '',
        langIndex: langIdx,
        t: dict
      });
    } catch (err) {
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  onMobileInput(e) { this.setData({ mobileInput: e.detail.value }); },
  onEmailInput(e) { this.setData({ emailInput: e.detail.value }); },

  async onLangChange(e) {
    const idx = Number(e.detail.value);
    const chosen = LANG_OPTIONS[idx] || LANG_OPTIONS[0];
    const applied = setLang(chosen.code);
    const dict = getDict(applied);
    this.setData({ langIndex: idx, t: dict });
    wx.setNavigationBarTitle({ title: dict.navProfile });
    wx.showToast({ title: dict.langSwitchedToast, icon: 'success' });

    // 同步持久化到云端 user_account.preferred_language，无需再单独点保存
    try {
      await callCloud('patientService', 'updateAccount', {
        preferred_language: applied
      });
    } catch (err) {
      // 静默容错，本地已立即生效
    }
  },

  async onSaveProfile() {
    const chosen = LANG_OPTIONS[this.data.langIndex] || LANG_OPTIONS[0];
    try {
      await callCloud('patientService', 'updateAccount', {
        mobile: this.data.mobileInput,
        email: this.data.emailInput,
        preferred_language: chosen.code
      }, { showLoading: true });
      setLang(chosen.code);
      this.syncLangUI(chosen.code);
      wx.showToast({ title: '保存成功', icon: 'success' });
      this.loadProfile();
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  goOrdersWithTab(e) {
    getApp().globalData.ordersTabTarget = e.currentTarget.dataset.tab || 'all';
    wx.switchTab({ url: '/pages/orders/orders' });
  },

  goPatients() { wx.navigateTo({ url: '/pages/patients/patients' }); },
  goOrders() { wx.switchTab({ url: '/pages/orders/orders' }); },
  goTransactions() { wx.navigateTo({ url: '/pages/transactions/transactions' }); },
  goAdminRules() { wx.navigateTo({ url: '/pages/adminRules/adminRules' }); },
  goDebug() { wx.navigateTo({ url: '/pages/debug/debug' }); }
});
