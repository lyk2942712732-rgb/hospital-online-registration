const { callCloud } = require('../../utils/api');
const {
  DOCUMENT_TYPES,
  RELATIONSHIP_TYPES,
  NATIONALITIES,
  getDocTypeLabel,
  getRelLabel
} = require('../../utils/constants');

const DOC_FORMAT_HINTS = {
  identity_card: '18 位居民身份证号，末位可为 X',
  passport: '5–17 位字母或数字护照号（首诊请携带原件）',
  foreign_permanent_residence: '15 位或 18 位外国人永久居留身份证号',
  hmt_residence_permit: '81/82/83 开头的 18 位港澳台居民居住证号',
  hk_macao_travel_permit: 'H 或 M 开头，后接 8–10 位数字',
  taiwan_travel_permit: '8 位数字台湾居民来往大陆通行证号',
  birth_certificate: '新生儿/儿童出生医学证明编号',
  other: '请输入目标医院认可的有效身份证件号码'
};

Page({
  data: {
    selectMode: false,
    loading: true,
    patients: [],
    showForm: false,
    docOptions: DOCUMENT_TYPES,
    docIndex: 0,
    docHint: DOC_FORMAT_HINTS.identity_card,
    relOptions: RELATIONSHIP_TYPES,
    relIndex: 0,
    natOptions: NATIONALITIES,
    natIndex: 0,
    sexOptions: [
      { value: 'male', label: '男' },
      { value: 'female', label: '女' },
      { value: 'other', label: '其他' },
      { value: 'unknown', label: '未知' }
    ],
    sexIndex: 0,
    form: {
      patient_name: '',
      birth_date: '1998-06-15',
      document_number: '',
      contact_mobile: '',
      default_flag: true,
      guardian_authorized: true
    }
  },

  onLoad(options) {
    this.setData({
      selectMode: options.select === '1',
      showForm: options.openForm === '1'
    });
    this.loadPatients();
  },

  async loadPatients() {
    this.setData({ loading: true });
    try {
      const res = await callCloud('patientService', 'listPatients');
      const list = (res.data.list || []).map(p => ({
        ...p,
        doc_type_label: getDocTypeLabel(p.document_type),
        rel_label: getRelLabel(p.relationship_type),
        blacklist_info: p.blacklist_info ? {
          ...p.blacklist_info,
          end_date: String(p.blacklist_info.blacklist_end_at || '').slice(0, 10)
        } : null
      }));
      this.setData({ loading: false, patients: list });
    } catch (err) {
      this.setData({ loading: false });
      wx.showToast({ title: err.message || '加载失败', icon: 'none' });
    }
  },

  openForm() {
    this.setData({ showForm: true });
  },

  closeForm() {
    this.setData({ showForm: false });
  },

  quickFillDemo() {
    const hasSelf = this.data.patients.some(p => p.relationship_type === 'self');
    if (!hasSelf) {
      this.setData({
        showForm: true,
        relIndex: 0,
        docIndex: 0,
        natIndex: 0,
        sexIndex: 0,
        form: {
          patient_name: '林思远',
          birth_date: '2001-05-18',
          document_number: '330106200105181234',
          contact_mobile: '13800138001',
          default_flag: true,
          guardian_authorized: true
        }
      });
    } else {
      this.setData({
        showForm: true,
        relIndex: 1, // 父母
        docIndex: 0,
        natIndex: 0,
        sexIndex: 1,
        form: {
          patient_name: '王秀兰',
          birth_date: '1972-10-08',
          document_number: '33010619721008452X',
          contact_mobile: '13900139002',
          default_flag: false,
          guardian_authorized: true
        }
      });
    }
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onRelChange(e) { this.setData({ relIndex: Number(e.detail.value) }); },
  onNatChange(e) { this.setData({ natIndex: Number(e.detail.value) }); },
  onSexChange(e) { this.setData({ sexIndex: Number(e.detail.value) }); },
  onDocChange(e) {
    const idx = Number(e.detail.value);
    const val = this.data.docOptions[idx].value;
    this.setData({ docIndex: idx, docHint: DOC_FORMAT_HINTS[val] || '' });
  },
  onBirthChange(e) { this.setData({ 'form.birth_date': e.detail.value }); },
  onDefaultSwitch(e) { this.setData({ 'form.default_flag': e.detail.value }); },
  onAuthSwitch(e) { this.setData({ 'form.guardian_authorized': e.detail.value }); },

  async onSubmitForm() {
    const { form, relOptions, relIndex, natOptions, natIndex, sexOptions, sexIndex, docOptions, docIndex } = this.data;
    try {
      await callCloud('patientService', 'addPatient', {
        patient_name: form.patient_name,
        nationality_code: natOptions[natIndex].value,
        sex: sexOptions[sexIndex].value,
        birth_date: form.birth_date,
        document_type: docOptions[docIndex].value,
        document_number: form.document_number,
        contact_mobile: form.contact_mobile,
        relationship_type: relOptions[relIndex].value,
        default_flag: form.default_flag,
        guardian_authorized: form.guardian_authorized
      }, { showLoading: true, loadingTitle: '实名核验中...' });

      wx.showToast({ title: '添加并核验通过', icon: 'success' });
      this.setData({
        showForm: false,
        'form.patient_name': '',
        'form.document_number': '',
        'form.contact_mobile': ''
      });
      await this.loadPatients();
    } catch (err) {
      wx.showModal({ title: '温馨提示', content: err.message || '请核对填写信息后重试。', showCancel: false });
    }
  },

  async onSetDefault(e) {
    const id = e.currentTarget.dataset.id;
    try {
      await callCloud('patientService', 'setDefaultPatient', { patient_id: id }, { showLoading: true });
      wx.showToast({ title: '已设为默认', icon: 'success' });
      this.loadPatients();
    } catch (err) {
      wx.showToast({ title: err.message, icon: 'none' });
    }
  },

  async onReverify(e) {
    const id = e.currentTarget.dataset.id;
    try {
      await callCloud('patientService', 'reverifyPatient', { patient_id: id }, { showLoading: true, loadingTitle: '实名核验中...' });
      wx.showToast({ title: '实名核验通过', icon: 'success' });
      this.loadPatients();
    } catch (err) {
      wx.showModal({ title: '核验失败', content: err.message, showCancel: false });
    }
  },

  onUnbind(e) {
    const { id, name } = e.currentTarget.dataset;
    wx.showModal({
      title: '解除就诊人绑定',
      content: `确定解除与「${name}」的授权绑定吗？解除后将无法为其发起新预约，历史订单仍会保留。`,
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await callCloud('patientService', 'unbindPatient', { patient_id: id }, { showLoading: true });
          wx.showToast({ title: '已解除绑定', icon: 'success' });
          this.loadPatients();
        } catch (err) {
          wx.showToast({ title: err.message, icon: 'none' });
        }
      }
    });
  },

  onCardTap(e) {
    if (!this.data.selectMode) return;
    const pat = e.currentTarget.dataset.pat;
    getApp().globalData.selectedPatient = pat;
    wx.navigateBack();
  },

  noop() {}
});
