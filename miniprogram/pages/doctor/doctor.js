const { callCloud } = require('../../utils/api');

Page({
  data: {
    doctorId: '',
    selectedHospitalId: '',
    doctor: null,
    practices: [],
    loading: true,
    schedules: []
  },

  onLoad(options) {
    this.setData({
      doctorId: options.doctor_id || '',
      selectedHospitalId: options.hospital_id || ''
    });
    this.loadDoctor();
  },

  async loadDoctor() {
    try {
      const res = await callCloud('resourceService', 'getDoctorDetail', {
        doctor_id: Number(this.data.doctorId)
      });
      const doc = res.data.doctor || {};
      this.setData({
        doctor: { ...doc, avatar_char: String(doc.doctor_name || '医').slice(0, 1) },
        practices: res.data.practices || []
      });
      wx.setNavigationBarTitle({ title: `${res.data.doctor.doctor_name} 医生主页` });
      await this.loadSchedules();
    } catch (err) {
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  async loadSchedules() {
    this.setData({ loading: true });
    try {
      const res = await callCloud('resourceService', 'getSchedules', {
        doctor_id: Number(this.data.doctorId),
        hospital_id: this.data.selectedHospitalId || undefined
      });
      this.setData({
        loading: false,
        schedules: res.data.schedules || []
      });
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载排班失败', icon: 'none' });
    }
  },

  onSelectHospital(e) {
    this.setData({ selectedHospitalId: e.currentTarget.dataset.hid || '' });
    this.loadSchedules();
  },

  onSelectSlot(e) {
    const slot = e.currentTarget.dataset.slot;
    getApp().globalData.bookingDraft = slot;
    wx.navigateTo({ url: '/pages/confirm/confirm' });
  }
});
