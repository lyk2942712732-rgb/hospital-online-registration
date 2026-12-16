const { callCloud } = require('../../utils/api');

Page({
  data: {
    hospitalId: '',
    hospital: null,
    bookingRule: null,
    campuses: [],
    selectedCampusIndex: 0,
    currentCampus: null
  },

  onLoad(options) {
    this.setData({ hospitalId: options.hospital_id || '' });
    this.loadDetail();
  },

  async loadDetail() {
    try {
      const res = await callCloud('resourceService', 'getHospitalDetail', {
        hospital_id: this.data.hospitalId
      }, { showLoading: true, loadingTitle: '加载医院信息' });
      const { hospital, campuses, booking_rule } = res.data;
      this.setData({
        hospital,
        bookingRule: booking_rule,
        campuses: campuses || [],
        selectedCampusIndex: 0,
        currentCampus: (campuses && campuses[0]) || null
      });
      wx.setNavigationBarTitle({ title: hospital.hospital_name });
    } catch (err) {
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  onSelectCampus(e) {
    const idx = Number(e.currentTarget.dataset.index);
    this.setData({
      selectedCampusIndex: idx,
      currentCampus: this.data.campuses[idx]
    });
  },

  goSchedule(e) {
    const dept = e.currentTarget.dataset.dept;
    const { hospital, currentCampus } = this.data;
    wx.navigateTo({
      url: `/pages/schedule/schedule?hospital_id=${hospital.hospital_id}&campus_id=${currentCampus.campus_id}&department_id=${dept.department_id}&department_name=${encodeURIComponent(dept.department_name)}&hospital_name=${encodeURIComponent(hospital.hospital_name)}&campus_name=${encodeURIComponent(currentCampus.campus_name)}`
    });
  }
});
