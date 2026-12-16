// 公共工具模块：表名常量、中文状态映射、AES加密脱敏、HMAC验签、ID与日期工具
const crypto = require('crypto');

const COLLECTIONS = {
  // 16 张正式业务表（严格对齐《医院预约挂号系统-数据库数据字典.xlsx》）
  USER_ACCOUNT: 'user_account',
  USER_AUTH: 'user_auth',
  PATIENT: 'patient',
  USER_PATIENT: 'user_patient',
  HOSPITAL: 'hospital',
  CAMPUS: 'campus',
  DEPARTMENT: 'department',
  DOCTOR: 'doctor',
  DOCTOR_HOSPITAL: 'doctor_hospital',
  SCHEDULE: 'schedule',
  BOOKING_RULE: 'booking_rule',
  APPOINTMENT: 'appointment',
  PAYMENT_ORDER: 'payment_order',
  REFUND_ORDER: 'refund_order',
  PATIENT_VIOLATION: 'patient_violation',
  NOTIFICATION: 'notification',
  // 6 张外部系统模拟与调试隔离集合（CloudBase 集合名须字母开头）
  MOCK_HIS_CATALOG: 'mock_his_catalog',
  MOCK_HIS_SCHEDULE: 'mock_his_schedule',
  MOCK_HIS_REG: 'mock_his_registration',
  MOCK_PAY_TXN: 'mock_pay_transaction',
  MOCK_DEBUG_CONFIG: 'mock_debug_config',
  MOCK_FLOW_LOG: 'mock_flow_log'
};

// 占用中状态：阻止同患者同医院同排班重复预约
const OCCUPYING_STATUSES = [
  'validating',
  'locking',
  'pending_payment',
  'payment_checking',
  'confirming',
  'booked',
  'cancel_pending',
  'checked_in',
  'in_consultation',
  'completed'
];

const STATUS_LABEL_CN = {
  validating: '信息核验中',
  locking: '号源锁定中',
  pending_payment: '待支付',
  payment_checking: '支付结果核对中',
  confirming: '医院确认中',
  booked: '预约成功（待就诊）',
  booking_failed: '预约失败',
  closed: '已关闭',
  cancel_pending: '退号处理中',
  cancelled: '已取消',
  no_show: '已爽约',
  checked_in: '已到院报到',
  in_consultation: '就诊中',
  completed: '已完成就诊'
};

function getStatusCn(status) {
  return STATUS_LABEL_CN[status] || '处理中';
}

const AES_KEY = crypto.createHash('sha256').update(process.env.DATA_ENC_KEY || 'HOSP_REG_SYS_DEMO_AES_KEY_2026').digest();
const CALLBACK_HMAC_SECRET = process.env.PAY_HMAC_SECRET || 'MOCK_PAY_GATEWAY_HMAC_SECRET_2026';

function encryptText(plain) {
  if (plain === null || plain === undefined || plain === '') return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', AES_KEY, iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptText(cipherText) {
  if (!cipherText || typeof cipherText !== 'string') return '';
  if (!cipherText.startsWith('v1:')) return cipherText;
  try {
    const [, ivHex, tagHex, encHex] = cipherText.split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', AES_KEY, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
    return dec.toString('utf8');
  } catch (e) {
    return '';
  }
}

function maskDocumentNumber(plain) {
  const s = String(plain || '').trim();
  if (s.length <= 4) return '****';
  if (s.length <= 8) return s.slice(0, 2) + '*'.repeat(s.length - 4) + s.slice(-2);
  return s.slice(0, 3) + '*'.repeat(Math.max(4, s.length - 7)) + s.slice(-4);
}

function maskMobile(mobile) {
  const s = String(mobile || '').trim();
  if (s.length < 7) return s;
  return s.slice(0, 3) + '****' + s.slice(-4);
}

function signPayload(payloadObj) {
  const keys = Object.keys(payloadObj).filter(k => k !== 'signature' && payloadObj[k] !== undefined && payloadObj[k] !== null).sort();
  const canonical = keys.map(k => `${k}=${typeof payloadObj[k] === 'object' ? JSON.stringify(payloadObj[k]) : String(payloadObj[k])}`).join('&');
  return crypto.createHmac('sha256', CALLBACK_HMAC_SECRET).update(canonical).digest('hex');
}

function verifyPayloadSignature(payloadObj, signature) {
  if (!signature) return false;
  const expected = signPayload(payloadObj);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(String(signature), 'hex'));
  } catch (e) {
    return false;
  }
}

function genBigIntId() {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}

function genBizNo(prefix) {
  const now = new Date();
  const ymd = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0')
  ].join('');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}${ymd}${rand}`;
}

function formatDate(d) {
  const dt = new Date(d);
  const offsetMs = 8 * 3600 * 1000;
  const bj = new Date(dt.getTime() + offsetMs);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function toBeijingIso(dateStr, timeStr) {
  const t = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  return new Date(`${dateStr}T${t}+08:00`).toISOString();
}

function roundMoney(num) {
  return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
}

const ADMIN_USER_IDS = [1797236345928623];

function isAdminAccount(account) {
  if (!account) return false;
  return account.account_role === 'admin' || ADMIN_USER_IDS.includes(Number(account.user_id));
}

function ok(data, message = '操作成功') {
  return { code: 0, message, data };
}

function fail(message, code = 400, extra = null) {
  return { code, message, data: extra };
}

module.exports = {
  COLLECTIONS,
  OCCUPYING_STATUSES,
  ADMIN_USER_IDS,
  isAdminAccount,
  STATUS_LABEL_CN,
  getStatusCn,
  encryptText,
  decryptText,
  maskDocumentNumber,
  maskMobile,
  signPayload,
  verifyPayloadSignature,
  genBigIntId,
  genBizNo,
  formatDate,
  addDays,
  toBeijingIso,
  roundMoney,
  ok,
  fail
};
