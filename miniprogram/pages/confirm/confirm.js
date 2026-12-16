const { callCloud, genRequestToken } = require('../../utils/api');
const { getDocTypeLabel, getRelLabel } = require('../../utils/constants');

Page({
  data: {
    draft: null,
    patients: [],
    selectedPatient: null,
    requestToken: '',
    captchaCode: '',
    captchaInput: '',
    agreed: true,
    submitting: false,
    submitHint: ''
  },

  onLoad() {
    const draft = getApp().globalData.bookingDraft;
    if (!draft) {
      wx.showToast({ title: '请先选择排班号源', icon: 'none' });
      setTimeout(() => wx.navigateBack(), 800);
      return;
    }
    this.setData({
      draft,
      requestToken: genRequestToken()
    });
    this.refreshCaptcha();
  },

  async onShow() {
    await this.loadPatients();
  },

  computeHint(nextPatch = {}) {
    const state = { ...this.data, ...nextPatch };
    let hint = '';
    if (!state.selectedPatient) {
      hint = '请先添加并选择一位已实名的就诊人';
    } else if (state.selectedPatient.is_currently_blacklisted) {
      hint = '所选就诊人当前处于预约限制期，请更换就诊人';
    } else if (String(state.captchaInput || '').trim() !== state.captchaCode) {
      hint = '请输入右侧显示的 4 位验证码';
    } else if (!state.agreed) {
      hint = '请先勾选同意上方医院预约与退费规则';
    }
    this.setData({ submitHint: hint });
  },

  async loadPatients() {
    try {
      const res = await callCloud('patientService', 'listPatients');
      const list = (res.data.list || []).map(p => ({
        ...p,
        doc_type_label: getDocTypeLabel(p.document_type),
        rel_label: getRelLabel(p.relationship_type)
      }));
      const picked = getApp().globalData.selectedPatient;
      let current = null;
      if (picked) {
        current = list.find(p => p.patient_id === picked.patient_id) || picked;
        getApp().globalData.selectedPatient = null;
      } else if (this.data.selectedPatient) {
        current = list.find(p => p.patient_id === this.data.selectedPatient.patient_id) || null;
      }
      if (!current) {
        current = list.find(p => p.default_flag) || list[0] || null;
      }
      this.setData({ patients: list, selectedPatient: current });
      this.computeHint({ selectedPatient: current });
    } catch (e) {
      console.error(e);
    }
  },

  onPickPatientCard(e) {
    const pat = e.currentTarget.dataset.pat;
    this.setData({ selectedPatient: pat });
    this.computeHint({ selectedPatient: pat });
  },

  refreshCaptcha() {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    this.setData({ captchaCode: code, captchaInput: code });
    this.computeHint({ captchaCode: code, captchaInput: code });
  },

  onCaptchaInput(e) {
    const val = e.detail.value;
    this.setData({ captchaInput: val });
    this.computeHint({ captchaInput: val });
  },

  toggleAgree() {
    const next = !this.data.agreed;
    this.setData({ agreed: next });
    this.computeHint({ agreed: next });
  },

  goManagePatients() {
    wx.navigateTo({ url: '/pages/patients/patients?select=1' });
  },

  async onSubmitBooking() {
    const { draft, selectedPatient, requestToken, captchaCode, captchaInput, agreed } = this.data;
    if (!selectedPatient) {
      wx.showToast({ title: '请先添加并选择就诊人', icon: 'none' });
      return;
    }
    if (String(captchaInput).trim() !== captchaCode) {
      wx.showToast({ title: '验证码输入不正确', icon: 'none' });
      return;
    }
    if (!agreed) {
      wx.showToast({ title: '请先阅读并勾选预约规则', icon: 'none' });
      return;
    }

    this.setData({ submitting: true });
    try {
      const res = await callCloud('appointmentService', 'createAppointment', {
        patient_id: selectedPatient.patient_id,
        hospital_id: draft.hospital_id,
        schedule_id: draft.schedule_id,
        request_token: requestToken,
        agreed_rules: agreed
      }, { showLoading: true, loadingTitle: draft.need_prepay ? '正在锁定号源...' : '正在确认挂号...' });

      const order = res.data.order;
      wx.showToast({ title: res.message || '提交成功', icon: 'none', duration: 2000 });
      setTimeout(() => {
        wx.redirectTo({ url: `/pages/orderDetail/orderDetail?order_no=${order.order_no}` });
      }, 600);
    } catch (err) {
      wx.showModal({
        title: '温馨提示',
        content: err.message || '预约提交未成功，请稍后再试。',
        showCancel: false
      });
    } finally {
      this.setData({ submitting: false });
    }
  }
});
