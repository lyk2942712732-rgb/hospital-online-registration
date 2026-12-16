const { callCloud, formatShortDateTime } = require('../../utils/api');

Page({
  data: {
    hospitalId: '',
    campusId: '',
    departmentId: '',
    hospitalName: '',
    campusName: '',
    departmentName: '',
    loading: true,
    weekTab: 0,
    dateList: [],
    visibleDates: [],
    selectedDate: '',
    allSchedules: [],
    dayDoctors: [],
    syncedText: ''
  },

  onLoad(options) {
    this.setData({
      hospitalId: options.hospital_id || '',
      campusId: options.campus_id || '',
      departmentId: options.department_id || '',
      hospitalName: decodeURIComponent(options.hospital_name || ''),
      campusName: decodeURIComponent(options.campus_name || ''),
      departmentName: decodeURIComponent(options.department_name || '')
    });
    if (this.data.departmentName) {
      wx.setNavigationBarTitle({ title: `${this.data.departmentName} - 排班` });
    }
  },

  onShow() {
    this.loadSchedules();
  },

  async loadSchedules() {
    this.setData({ loading: true });
    try {
      const res = await callCloud('resourceService', 'getSchedules', {
        hospital_id: this.data.hospitalId,
        campus_id: this.data.campusId,
        department_id: this.data.departmentId
      });
      const { dateList = [], schedules = [], synced_at } = res.data || {};
      const firstAvail = dateList.find(d => d.hasAvailable) || dateList[0];
      const selectedDate = this.data.selectedDate || (firstAvail ? firstAvail.date : '');
      const weekTab = this.data.weekTab;

      this.setData({
        loading: false,
        dateList,
        visibleDates: weekTab === 0 ? dateList.slice(0, 7) : dateList.slice(7, 14),
        selectedDate,
        allSchedules: schedules,
        syncedText: formatShortDateTime(synced_at).slice(11)
      });
      this.filterDayDoctors(selectedDate, schedules);
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '排班同步失败', icon: 'none' });
    }
  },

  onSwitchWeek(e) {
    const tab = Number(e.currentTarget.dataset.tab);
    const visibleDates = tab === 0 ? this.data.dateList.slice(0, 7) : this.data.dateList.slice(7, 14);
    const first = visibleDates.find(d => d.hasAvailable) || visibleDates[0];
    const nextDate = first ? first.date : this.data.selectedDate;
    this.setData({ weekTab: tab, visibleDates, selectedDate: nextDate });
    this.filterDayDoctors(nextDate, this.data.allSchedules);
  },

  onSelectDate(e) {
    const date = e.currentTarget.dataset.date;
    this.setData({ selectedDate: date });
    this.filterDayDoctors(date, this.data.allSchedules);
  },

  filterDayDoctors(dateStr, schedules) {
    const daySlots = (schedules || []).filter(s => s.visit_date === dateStr);
    const map = {};
    for (const s of daySlots) {
      const k = s.his_doctor_code;
      if (!map[k]) {
        map[k] = {
          his_doctor_code: k,
          doctor_id: s.doctor_id,
          doctor_name: s.doctor_name,
          avatar_char: String(s.doctor_name || '医').slice(0, 1),
          professional_title: s.professional_title,
          specialty: s.specialty,
          slots: []
        };
      }
      map[k].slots.push(s);
    }
    this.setData({ dayDoctors: Object.values(map) });
  },

  goDoctor(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/doctor/doctor?doctor_id=${id}&hospital_id=${this.data.hospitalId}` });
  },

  onSelectSlot(e) {
    const slot = e.currentTarget.dataset.slot;
    getApp().globalData.bookingDraft = slot;
    wx.navigateTo({ url: '/pages/confirm/confirm' });
  }
});
