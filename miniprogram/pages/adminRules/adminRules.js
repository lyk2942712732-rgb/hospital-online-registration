const { callCloud, formatShortDateTime } = require('../../utils/api');

function isoToBjDateAndTime(isoStr) {
  const dt = isoStr ? new Date(isoStr) : new Date();
  const bj = new Date((Number.isNaN(dt.getTime()) ? Date.now() : dt.getTime()) + 8 * 3600 * 1000);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mm = String(bj.getUTCMinutes()).padStart(2, '0');
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

Page({
  data: {
    loading: true,
    forbidden: false,
    saving: false,
    hospitals: [],
    hospIndex: 0,
    selectedHospitalId: '',
    currentRule: null,
    currentEffectiveText: '',
    nextVersionNo: 2,
    historyRules: [],
    effectiveDate: '',
    effectiveTime: '',
    needPrepay: true,
    noShowTriggerText: 4,
    form: {
      booking_days: '14',
      booking_restrictions: '',
      payment_timeout_minutes: '15',
      cancel_rule_type: 'before_start',
      cancel_lead_minutes: '120',
      refund_allowed: true,
      refund_percent: '100',
      refund_conditions: '',
      no_show_limit: '3',
      no_show_window_days: '180',
      blacklist_duration_days: '30',
      no_show_scope: 'hospital',
      late_cancel_as_violation: false,
      other_violation_rules: ''
    }
  },

  onLoad() {
    this.loadRules('');
  },

  async onPullDownRefresh() {
    await this.loadRules(this.data.selectedHospitalId);
    wx.stopPullDownRefresh();
  },

  applyRuleToForm(rule, historyList) {
    const r = rule || {};
    const dt = isoToBjDateAndTime(r.effective_at);
    const ratioNum = r.refund_ratio !== undefined && r.refund_ratio !== null ? Number(r.refund_ratio) : 1;
    const refundPercent = Math.round(ratioNum * 10000) / 100;
    const payMin = r.payment_timeout_minutes !== undefined ? Number(r.payment_timeout_minutes) : 15;
    const noShowLimit = r.no_show_limit !== undefined && r.no_show_limit !== null ? Number(r.no_show_limit) : 3;

    this.setData({
      currentRule: rule || null,
      currentEffectiveText: rule ? formatShortDateTime(rule.effective_at) : '',
      nextVersionNo: rule ? Number(rule.version_no || 1) + 1 : 1,
      effectiveDate: dt.date,
      effectiveTime: dt.time,
      needPrepay: payMin > 0,
      noShowTriggerText: noShowLimit + 1,
      historyRules: (historyList || []).map(item => ({
        ...item,
        effectiveText: formatShortDateTime(item.effective_at),
        refundPct: Math.round(Number(item.refund_ratio || 0) * 100)
      })),
      form: {
        booking_days: String(r.booking_days !== undefined ? r.booking_days : 14),
        booking_restrictions: r.booking_restrictions || '',
        payment_timeout_minutes: String(payMin > 0 ? payMin : 15),
        cancel_rule_type: r.cancel_rule_type || 'before_start',
        cancel_lead_minutes: String(r.cancel_lead_minutes !== undefined ? r.cancel_lead_minutes : 120),
        refund_allowed: r.refund_allowed !== undefined ? Boolean(r.refund_allowed) : true,
        refund_percent: String(refundPercent),
        refund_conditions: r.refund_conditions || '',
        no_show_limit: String(noShowLimit),
        no_show_window_days: r.no_show_window_days !== null && r.no_show_window_days !== undefined ? String(r.no_show_window_days) : '',
        blacklist_duration_days: String(r.blacklist_duration_days !== undefined ? r.blacklist_duration_days : 30),
        no_show_scope: r.no_show_scope || 'hospital',
        late_cancel_as_violation: Boolean(r.late_cancel_as_violation),
        other_violation_rules: r.other_violation_rules || ''
      }
    });
  },

  async loadRules(hospitalId) {
    this.setData({ loading: true });
    try {
      const res = await callCloud('resourceService', 'adminGetHospitalRules', {
        hospital_id: hospitalId || undefined
      });
      const { hospitals = [], selected_hospital_id, current_rule, history_rules = [] } = res.data || {};
      const idx = Math.max(0, hospitals.findIndex(h => h.hospital_id === selected_hospital_id));
      this.setData({
        loading: false,
        forbidden: false,
        hospitals,
        hospIndex: idx,
        selectedHospitalId: selected_hospital_id
      });
      this.applyRuleToForm(current_rule, history_rules);
    } catch (err) {
      this.setData({
        loading: false,
        forbidden: err.code === 403
      });
      wx.showToast({ title: err.message || '加载规则失败', icon: 'none' });
    }
  },

  onHospitalChange(e) {
    const idx = Number(e.detail.value);
    const h = this.data.hospitals[idx];
    if (!h) return;
    this.setData({ hospIndex: idx, selectedHospitalId: h.hospital_id });
    this.loadRules(h.hospital_id);
  },

  onPickPayMode(e) {
    const mode = e.currentTarget.dataset.mode;
    const isPrepay = mode === 'prepay';
    const patch = { needPrepay: isPrepay };
    if (isPrepay && (!this.data.form.payment_timeout_minutes || Number(this.data.form.payment_timeout_minutes) <= 0)) {
      patch['form.payment_timeout_minutes'] = '15';
    }
    this.setData(patch);
  },

  onFieldInput(e) {
    const key = e.currentTarget.dataset.key;
    const val = e.detail.value;
    const patch = { [`form.${key}`]: val };
    if (key === 'no_show_limit') {
      const n = parseInt(val, 10);
      patch.noShowTriggerText = Number.isInteger(n) && n > 0 ? n + 1 : 4;
    }
    this.setData(patch);
  },

  onQuickFill(e) {
    const { key, val } = e.currentTarget.dataset;
    const patch = { [`form.${key}`]: String(val) };
    if (key === 'no_show_limit') {
      const n = parseInt(val, 10);
      patch.noShowTriggerText = Number.isInteger(n) && n > 0 ? n + 1 : 4;
    }
    this.setData(patch);
  },

  onPickCancelType(e) {
    this.setData({ 'form.cancel_rule_type': e.currentTarget.dataset.val });
  },

  onRefundAllowedChange(e) {
    const checked = Boolean(e.detail.value);
    const patch = { 'form.refund_allowed': checked };
    if (!checked) {
      patch['form.refund_percent'] = '0';
    } else if (Number(this.data.form.refund_percent) <= 0) {
      patch['form.refund_percent'] = '100';
    }
    this.setData(patch);
  },

  onPickNoShowScope(e) {
    this.setData({ 'form.no_show_scope': e.currentTarget.dataset.val });
  },

  onLateCancelChange(e) {
    this.setData({ 'form.late_cancel_as_violation': Boolean(e.detail.value) });
  },

  onEffDateChange(e) { this.setData({ effectiveDate: e.detail.value }); },
  onEffTimeChange(e) { this.setData({ effectiveTime: e.detail.value }); },

  onSetNowEffective() {
    const dt = isoToBjDateAndTime(new Date().toISOString());
    this.setData({ effectiveDate: dt.date, effectiveTime: dt.time });
    wx.showToast({ title: '已设为当前时间', icon: 'none' });
  },

  async onSaveRule() {
    const f = this.data.form;
    const hosp = this.data.hospitals[this.data.hospIndex];
    if (!hosp) return;

    const pctNum = Number(f.refund_percent);
    if (f.refund_allowed && (Number.isNaN(pctNum) || pctNum < 0 || pctNum > 100)) {
      wx.showModal({ title: '填写有误', content: '退款比例请填写 0 至 100 之间的数字（如 100 表示全额退款，80 表示退 80%）。', showCancel: false });
      return;
    }
    const payTimeout = this.data.needPrepay ? parseInt(f.payment_timeout_minutes, 10) : 0;
    if (this.data.needPrepay && (!Number.isInteger(payTimeout) || payTimeout < 1)) {
      wx.showModal({ title: '填写有误', content: '选择「线上预付锁号」时，待支付保留时长请至少设为 1 分钟。', showCancel: false });
      return;
    }

    const effectiveIso = new Date(`${this.data.effectiveDate}T${this.data.effectiveTime}:00+08:00`).toISOString();
    this.setData({ saving: true });
    try {
      const res = await callCloud('resourceService', 'adminSaveBookingRule', {
        hospital_id: hosp.hospital_id,
        booking_days: f.booking_days,
        booking_restrictions: f.booking_restrictions,
        payment_timeout_minutes: payTimeout,
        cancel_rule_type: f.cancel_rule_type,
        cancel_lead_minutes: f.cancel_rule_type === 'visit_day_start' ? 0 : f.cancel_lead_minutes,
        refund_allowed: f.refund_allowed,
        refund_ratio: f.refund_allowed ? Math.round(pctNum * 100) / 10000 : 0,
        refund_conditions: f.refund_conditions,
        effective_at: effectiveIso,
        no_show_limit: f.no_show_limit,
        no_show_window_days: f.no_show_window_days,
        blacklist_duration_days: f.blacklist_duration_days,
        no_show_scope: f.no_show_scope,
        late_cancel_as_violation: f.late_cancel_as_violation,
        other_violation_rules: f.other_violation_rules
      }, { showLoading: true, loadingTitle: '正在发布新规则...' });

      const { rule, history_rules, schedules_prepay_synced } = res.data || {};
      this.applyRuleToForm(rule, history_rules);
      wx.showModal({
        title: `新规则已生效（第 ${rule ? rule.version_no : ''} 版）`,
        content: schedules_prepay_synced
          ? `${hosp.hospital_name}的业务规则已更新，并已同步刷新本院未来 14 天排班的缴费方式。`
          : `${hosp.hospital_name}的新版业务规则已保存并实时生效。`,
        showCancel: false
      });
    } catch (err) {
      wx.showModal({ title: '请核对配置项', content: err.message || '保存失败，请检查填写内容', showCancel: false });
    } finally {
      this.setData({ saving: false });
    }
  }
});
