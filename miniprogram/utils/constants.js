// 严格对齐数据库字典与PPT状态机的中文标签映射
const APPOINTMENT_STATUS_MAP = {
  validating: { text: '待校验', color: '#FA8C16', bg: '#FFF7E6' },
  locking: { text: '待锁号/核对中', color: '#FA8C16', bg: '#FFF7E6' },
  pending_payment: { text: '待支付', color: '#FA541C', bg: '#FFF2E8' },
  payment_checking: { text: '支付到期核对中', color: '#722ED1', bg: '#F9F0FF' },
  confirming: { text: '待医院确认', color: '#1677FF', bg: '#E6F4FF' },
  booked: { text: '预约成功 · 待就诊', color: '#00A870', bg: '#E8F8F2' },
  booking_failed: { text: '预约失败', color: '#E34D59', bg: '#FFF0F1' },
  closed: { text: '已关闭', color: '#8C8C8C', bg: '#F5F5F5' },
  cancel_pending: { text: '取消处理中', color: '#FA8C16', bg: '#FFF7E6' },
  cancelled: { text: '已取消', color: '#8C8C8C', bg: '#F5F5F5' },
  no_show: { text: '已爽约', color: '#E34D59', bg: '#FFF0F1' },
  checked_in: { text: '已报到', color: '#1677FF', bg: '#E6F4FF' },
  in_consultation: { text: '就诊中', color: '#13C2C2', bg: '#E6FFFB' },
  completed: { text: '已完成就诊', color: '#00A870', bg: '#E8F8F2' }
};

const PAYMENT_STATUS_MAP = {
  pending: { text: '待支付', color: '#FA541C' },
  paid: { text: '已支付(已核验)', color: '#00A870' },
  failed: { text: '支付失败', color: '#E34D59' },
  closed: { text: '已关闭', color: '#8C8C8C' },
  unknown: { text: '待核对(结果不明)', color: '#722ED1' }
};

const REFUND_STATUS_MAP = {
  requested: { text: '退款已申请', color: '#FA8C16' },
  processing: { text: '退款处理中', color: '#1677FF' },
  succeeded: { text: '已退款到账', color: '#00A870' },
  failed: { text: '退款失败', color: '#E34D59' },
  exception: { text: '退款异常(可重试)', color: '#E34D59' }
};

const DOCUMENT_TYPES = [
  { value: 'identity_card', label: '居民身份证' },
  { value: 'passport', label: '护照' },
  { value: 'foreign_permanent_residence', label: '外国人永久居留身份证' },
  { value: 'hmt_residence_permit', label: '港澳台居民居住证' },
  { value: 'hk_macao_travel_permit', label: '港澳居民来往内地通行证' },
  { value: 'taiwan_travel_permit', label: '台湾居民来往大陆通行证' },
  { value: 'birth_certificate', label: '出生医学证明' },
  { value: 'other', label: '其他有效证件' }
];

const RELATIONSHIP_TYPES = [
  { value: 'self', label: '本人' },
  { value: 'parent', label: '父母' },
  { value: 'child', label: '子女' },
  { value: 'spouse', label: '配偶' },
  { value: 'relative', label: '其他亲属' },
  { value: 'friend', label: '朋友' },
  { value: 'other', label: '其他' }
];

const NATIONALITIES = [
  { value: 'CHN', label: '中国 (CHN)' },
  { value: 'HKG', label: '中国香港 (HKG)' },
  { value: 'MAC', label: '中国澳门 (MAC)' },
  { value: 'TWN', label: '中国台湾 (TWN)' },
  { value: 'USA', label: '美国 (USA)' },
  { value: 'GBR', label: '英国 (GBR)' },
  { value: 'JPN', label: '日本 (JPN)' },
  { value: 'SGP', label: '新加坡 (SGP)' }
];

const HOSPITAL_TYPE_MAP = {
  public: '公立',
  private: '民营',
  other: '其他'
};

function getDocTypeLabel(val) {
  const f = DOCUMENT_TYPES.find(x => x.value === val);
  return f ? f.label : val;
}

function getRelLabel(val) {
  const f = RELATIONSHIP_TYPES.find(x => x.value === val);
  return f ? f.label : val;
}

module.exports = {
  APPOINTMENT_STATUS_MAP,
  PAYMENT_STATUS_MAP,
  REFUND_STATUS_MAP,
  DOCUMENT_TYPES,
  RELATIONSHIP_TYPES,
  NATIONALITIES,
  HOSPITAL_TYPE_MAP,
  getDocTypeLabel,
  getRelLabel
};
