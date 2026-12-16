const { callCloud, formatShortDateTime } = require('../../utils/api');
const { getLang, setLang, getDict, applyTabBarLang } = require('../../utils/i18n');

Page({
  data: {
    t: getDict(),
    loading: true,
    cities: ['全部城市'],
    cityIndex: 0,
    selectedCity: '全部城市',
    keyword: '',
    hospitalType: 'all',
    sortIndex: 0,
    sortOptions: [
      { value: 'default', label: '综合排序' },
      { value: 'remaining', label: '余号优先' },
      { value: 'fee_asc', label: '费用由低到高' }
    ],
    hospitals: [],
    matchedDoctors: [],
    matchedDepartments: [],
    recommendedDepartment: null,
    hotKeywords: ['高血压', '咳嗽', '失眠', '鼻炎', '湿疹', '儿科', '陈明远'],
    popularDepts: ['心血管内科', '消化内科', '呼吸内科', '神经内科', '皮肤科', '骨科', '眼科', '儿科'],
    upcomingOrder: null
  },

  applyI18n(code) {
    const lang = code || getLang();
    const d = getDict(lang);
    applyTabBarLang(lang);
    wx.setNavigationBarTitle({ title: d.navHome });
    this.setData({
      t: d,
      sortOptions: [
        { value: 'default', label: d.sortDefault },
        { value: 'remaining', label: d.sortRemaining },
        { value: 'fee_asc', label: d.sortFeeAsc }
      ]
    });
  },

  async onLoad() {
    this.applyI18n();
    await this.bootstrap();
  },

  async onShow() {
    this.applyI18n();
    if (getApp().globalData.initialized) {
      this.loadResources();
      this.loadUpcomingOrder();
    }
  },

  async onPullDownRefresh() {
    await Promise.all([this.loadResources(), this.loadUpcomingOrder()]);
    wx.stopPullDownRefresh();
  },

  async bootstrap() {
    this.setData({ loading: true });
    try {
      await callCloud('seedInit', 'initAll');
      const loginRes = await callCloud('patientService', 'login');
      const acc = loginRes.data.account;
      getApp().globalData.account = acc;
      if (acc && acc.preferred_language) {
        const applied = setLang(acc.preferred_language);
        this.applyI18n(applied);
      }
      getApp().globalData.initialized = true;
      await Promise.all([this.loadResources(), this.loadUpcomingOrder()]);
    } catch (err) {
      console.error('bootstrap error:', err);
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载遇到一点问题，请下拉刷新', icon: 'none', duration: 2500 });
    }
  },

  async onManualInit() {
    await this.bootstrap();
  },

  async loadUpcomingOrder() {
    try {
      const res = await callCloud('appointmentService', 'listOrders', { statusGroup: 'booked' });
      const up = res.data && res.data.upcomingOrder;
      if (up) {
        const st = formatShortDateTime(up.visit_start_at).slice(11);
        const en = formatShortDateTime(up.visit_end_at).slice(11);
        this.setData({ upcomingOrder: { ...up, visit_time_text: `${st}-${en}` } });
      } else {
        this.setData({ upcomingOrder: null });
      }
    } catch (e) {
      // 首页提醒卡静默容错
    }
  },

  async loadResources() {
    try {
      const sortBy = this.data.sortOptions[this.data.sortIndex].value;
      const res = await callCloud('resourceService', 'getHomeData', {
        city: this.data.selectedCity,
        keyword: this.data.keyword,
        sortBy,
        hospitalType: this.data.hospitalType
      });
      const data = res.data || {};
      const hospitals = (data.hospitals || []).map(h => ({
        ...h,
        department_preview_text: (h.department_preview || []).join(' · ')
      }));
      const matchedDoctors = (data.matchedDoctors || []).map(d => ({
        ...d,
        avatar_char: String(d.doctor_name || '医').slice(0, 1)
      }));
      this.setData({
        loading: false,
        cities: data.cities && data.cities.length ? data.cities : ['全部城市'],
        hospitals,
        matchedDoctors,
        matchedDepartments: data.matchedDepartments || [],
        recommendedDepartment: data.recommendedDepartment || null,
        hotKeywords: data.hotKeywords || this.data.hotKeywords,
        popularDepts: data.popularDepts || this.data.popularDepts
      });
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  onCityChange(e) {
    const idx = Number(e.detail.value);
    const city = this.data.cities[idx] || '全部城市';
    this.setData({ cityIndex: idx, selectedCity: city });
    getApp().globalData.selectedCity = city;
    this.loadResources();
  },

  onKeywordInput(e) {
    this.setData({ keyword: e.detail.value });
  },

  onSearchConfirm() {
    this.loadResources();
  },

  onHotKeywordTap(e) {
    const kw = e.currentTarget.dataset.kw || '';
    this.setData({ keyword: kw });
    this.loadResources();
  },

  onClearSearch() {
    this.setData({ keyword: '', recommendedDepartment: null });
    this.loadResources();
  },

  onTypeFilter(e) {
    this.setData({ hospitalType: e.currentTarget.dataset.type });
    this.loadResources();
  },

  onSortChange(e) {
    this.setData({ sortIndex: Number(e.detail.value) });
    this.loadResources();
  },

  goHospital(e) {
    wx.navigateTo({ url: `/pages/hospital/hospital?hospital_id=${e.currentTarget.dataset.id}` });
  },

  goDoctor(e) {
    wx.navigateTo({ url: `/pages/doctor/doctor?doctor_id=${e.currentTarget.dataset.id}` });
  },

  goScheduleDirect(e) {
    const { hid, cid, did, dname, hname, cname } = e.currentTarget.dataset;
    wx.navigateTo({
      url: `/pages/schedule/schedule?hospital_id=${hid}&campus_id=${cid}&department_id=${did}&department_name=${encodeURIComponent(dname)}&hospital_name=${encodeURIComponent(hname)}&campus_name=${encodeURIComponent(cname)}`
    });
  },

  goOrderDetail(e) {
    wx.navigateTo({ url: `/pages/orderDetail/orderDetail?order_no=${e.currentTarget.dataset.no}` });
  },

  goPatients() {
    wx.navigateTo({ url: '/pages/patients/patients' });
  },

  goOrders() {
    wx.switchTab({ url: '/pages/orders/orders' });
  },

  goTransactions() {
    wx.navigateTo({ url: '/pages/transactions/transactions' });
  },

  goMessages() {
    wx.switchTab({ url: '/pages/messages/messages' });
  }
});
