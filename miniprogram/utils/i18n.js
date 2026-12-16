const STORAGE_KEY = 'preferred_language';

const LANG_OPTIONS = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' }
];

const DICTS = {
  'zh-CN': {
    langName: '简体中文',
    tabHome: '预约挂号',
    tabOrders: '我的预约',
    tabMessages: '消息通知',
    tabProfile: '个人中心',
    navHome: '医院在线预约挂号',
    navOrders: '我的预约',
    navMessages: '消息通知',
    navProfile: '个人中心',
    // Home
    allCities: '全部城市',
    searchPh: '搜医院、科室、医生或疾病',
    searchBtn: '搜索',
    hotLabel: '热搜：',
    qPatients: '就诊人',
    qPatientsSub: '实名与亲友',
    qOrders: '我的预约',
    qOrdersSub: '凭证与退号',
    qTxns: '支付退款',
    qTxnsSub: '资金明细',
    qMsgs: '消息通知',
    qMsgsSub: '进度与短信',
    upcomingTitle: '即将就诊提醒',
    viewCert: '查看凭证 ›',
    deptQuickTitle: '按科室找医生',
    deptQuickSub: '点击直达对应科室与专家',
    smartGuide: '智能导诊',
    typeAll: '全部性质',
    typePublic: '公立',
    typePrivate: '民营',
    sortDefault: '综合排序',
    sortRemaining: '余号最多',
    sortFeeAsc: '挂号费最低',
    coopHosps: '合作医院',
    liveSync: '实时同步号源',
    loadingHosps: '正在加载医院与号源信息...',
    noHosps: '暂无符合条件的医院',
    reload: '重新加载',
    publicTag: '公立医院',
    privateTag: '民营医院',
    prepayTag: '需线上预付锁号',
    freePayTag: '免预付到院缴费',
    campusLabel: '院区：',
    hotDeptLabel: '热门科室：',
    chooseDept: '选择院区/科室 ›',
    // Orders
    ordTabAll: '全部',
    ordTabPending: '进行中',
    ordTabBooked: '待就诊',
    ordTabRefund: '退款',
    ordTabDone: '已结束',
    ordLoading: '正在加载预约订单...',
    ordEmpty: '暂无此类预约记录',
    ordGoBook: '去预约挂号',
    ordVisitTime: '就诊时间：',
    ordPatient: '就诊人：',
    ordFee: '挂号费：',
    ordNo: '单号：',
    ordDetailLink: '查看凭证与操作 ›',
    // Messages
    msgInApp: '站内消息',
    msgSms: '短信通知',
    msgLoading: '正在加载通知记录...',
    msgEmpty: '暂无通知记录，完成预约后将自动生成站内消息与短信凭证',
    msgOrderNo: '订单：',
    msgViewDetail: '查看挂号详情 ›',
    // Profile
    profAdminUser: '系统管理员账户',
    profWechatUser: '微信授权账户',
    profAdminBadge: '管理员',
    profAccountId: '账户ID：',
    profBoundPatients: '已绑定有效就诊人：',
    profPersonUnit: '位',
    profLangPrefix: '语言：',
    statUpcoming: '待就诊',
    statPendingPay: '待支付',
    statRefund: '退款处理',
    adminCardTitle: '医院业务规则管理',
    adminCardSub: '配置各院可约天数、预付时限、退号退费与爽约黑名单规则',
    accountInfoTitle: '账户资料',
    wechatVerified: '微信已认证',
    mobileLabel: '绑定手机号',
    mobilePh: '输入手机号（选填）',
    emailLabel: '电子邮箱',
    emailPh: '输入邮箱（选填）',
    langLabel: '首选语言',
    saveProfileBtn: '保存账户资料',
    menuPatients: '就诊人管理与实名核验',
    menuPatientsSub: '支持本人、亲友代办及8种国际/港澳台证件',
    menuOrders: '我的预约订单与电子凭证',
    menuOrdersSub: '查看预约进度、电子就诊码与退号',
    menuTxns: '支付与退款记录',
    menuTxnsSub: '查看全部挂号缴费与原路退款资金流水',
    menuDebug: '答辩演示调试台',
    menuDebugSub: '网关故障注入、28项功能导航与F01-F40日志',
    langSwitchedToast: '已切换为简体中文'
  },
  en: {
    langName: 'English',
    tabHome: 'Book',
    tabOrders: 'Orders',
    tabMessages: 'Messages',
    tabProfile: 'Profile',
    navHome: 'Hospital Registration',
    navOrders: 'My Appointments',
    navMessages: 'Notifications',
    navProfile: 'My Profile',
    // Home
    allCities: 'All Cities',
    searchPh: 'Search hospital, dept, doctor or symptom',
    searchBtn: 'Search',
    hotLabel: 'Hot:',
    qPatients: 'Patients',
    qPatientsSub: 'ID & Family',
    qOrders: 'Orders',
    qOrdersSub: 'Pass & Cancel',
    qTxns: 'Payments',
    qTxnsSub: 'Pay & Refund',
    qMsgs: 'Messages',
    qMsgsSub: 'Alerts & SMS',
    upcomingTitle: 'Upcoming Visit',
    viewCert: 'View Pass ›',
    deptQuickTitle: 'Browse by Department',
    deptQuickSub: 'Tap to find matching specialists',
    smartGuide: 'Symptom Guide',
    typeAll: 'All',
    typePublic: 'Public',
    typePrivate: 'Private',
    sortDefault: 'Recommended',
    sortRemaining: 'Most Slots',
    sortFeeAsc: 'Lowest Fee',
    coopHosps: 'Partner Hospitals',
    liveSync: 'Live Slots',
    loadingHosps: 'Loading hospitals & schedules...',
    noHosps: 'No matching hospitals found',
    reload: 'Reload',
    publicTag: 'Public',
    privateTag: 'Private',
    prepayTag: 'Prepay Required',
    freePayTag: 'Pay at Hospital',
    campusLabel: 'Campus: ',
    hotDeptLabel: 'Departments: ',
    chooseDept: 'Select Dept ›',
    // Orders
    ordTabAll: 'All',
    ordTabPending: 'Active',
    ordTabBooked: 'Booked',
    ordTabRefund: 'Refund',
    ordTabDone: 'Closed',
    ordLoading: 'Loading appointments...',
    ordEmpty: 'No appointments in this tab',
    ordGoBook: 'Book Now',
    ordVisitTime: 'Visit: ',
    ordPatient: 'Patient: ',
    ordFee: 'Fee: ',
    ordNo: 'Order: ',
    ordDetailLink: 'Pass & Actions ›',
    // Messages
    msgInApp: 'In-App',
    msgSms: 'SMS',
    msgLoading: 'Loading notifications...',
    msgEmpty: 'No notifications yet. Messages appear after booking.',
    msgOrderNo: 'Order: ',
    msgViewDetail: 'View Details ›',
    // Profile
    profAdminUser: 'System Administrator',
    profWechatUser: 'WeChat Account',
    profAdminBadge: 'Admin',
    profAccountId: 'Account ID: ',
    profBoundPatients: 'Verified Patients: ',
    profPersonUnit: '',
    profLangPrefix: 'Lang: ',
    statUpcoming: 'Upcoming',
    statPendingPay: 'Unpaid',
    statRefund: 'Refunding',
    adminCardTitle: 'Hospital Rule Console',
    adminCardSub: 'Configure booking window, prepay, cancel/refund & no-show rules',
    accountInfoTitle: 'Account Settings',
    wechatVerified: 'Verified',
    mobileLabel: 'Mobile',
    mobilePh: 'Enter mobile (optional)',
    emailLabel: 'Email',
    emailPh: 'Enter email (optional)',
    langLabel: 'Language',
    saveProfileBtn: 'Save Profile',
    menuPatients: 'Patients & Real-Name Verification',
    menuPatientsSub: 'Self, family members & 8 international ID types',
    menuOrders: 'Appointments & Digital Pass',
    menuOrdersSub: 'Track status, QR pass & cancellation',
    menuTxns: 'Payments & Refunds',
    menuTxnsSub: 'View registration fee & refund ledger',
    menuDebug: 'Demo & Debug Console',
    menuDebugSub: 'Fault injection, 28 features & F01–F40 flow logs',
    langSwitchedToast: 'Switched to English'
  },
  ja: {
    langName: '日本語',
    tabHome: '予約',
    tabOrders: '予約履歴',
    tabMessages: 'お知らせ',
    tabProfile: 'マイページ',
    navHome: '病院オンライン予約',
    navOrders: '予約履歴',
    navMessages: 'お知らせ通知',
    navProfile: 'マイページ',
    // Home
    allCities: '全エリア',
    searchPh: '病院・診療科・医師・症状を検索',
    searchBtn: '検索',
    hotLabel: '人気:',
    qPatients: '受診者',
    qPatientsSub: '本人・家族',
    qOrders: '予約履歴',
    qOrdersSub: '受診票・取消',
    qTxns: '決済履歴',
    qTxnsSub: '支払・返金',
    qMsgs: 'お知らせ',
    qMsgsSub: '通知・SMS',
    upcomingTitle: 'まもなく受診予定',
    viewCert: '受診票を見る ›',
    deptQuickTitle: '診療科から探す',
    deptQuickSub: 'タップして専門医を表示',
    smartGuide: '症状ナビ',
    typeAll: 'すべて',
    typePublic: '公立',
    typePrivate: '私立',
    sortDefault: 'おすすめ順',
    sortRemaining: '空き枠順',
    sortFeeAsc: '料金が安い順',
    coopHosps: '提携病院',
    liveSync: '空き枠リアルタイム同期',
    loadingHosps: '病院・予約枠を読み込み中...',
    noHosps: '該当する病院が見つかりません',
    reload: '再読み込み',
    publicTag: '公立病院',
    privateTag: '私立病院',
    prepayTag: '事前決済',
    freePayTag: '当日窓口払',
    campusLabel: '分院：',
    hotDeptLabel: '主な診療科：',
    chooseDept: '診療科を選択 ›',
    // Orders
    ordTabAll: 'すべて',
    ordTabPending: '手続中',
    ordTabBooked: '受診予定',
    ordTabRefund: '返金',
    ordTabDone: '完了',
    ordLoading: '予約履歴を読み込み中...',
    ordEmpty: '該当する予約はありません',
    ordGoBook: '予約へ進む',
    ordVisitTime: '受診日時：',
    ordPatient: '受診者：',
    ordFee: '診察予約料：',
    ordNo: '予約番号：',
    ordDetailLink: '詳細・操作 ›',
    // Messages
    msgInApp: 'アプリ通知',
    msgSms: 'SMS通知',
    msgLoading: '通知を読み込み中...',
    msgEmpty: '通知はまだありません。予約後に自動生成されます。',
    msgOrderNo: '予約番号：',
    msgViewDetail: '予約詳細へ ›',
    // Profile
    profAdminUser: 'システム管理者',
    profWechatUser: 'WeChat連携アカウント',
    profAdminBadge: '管理者',
    profAccountId: 'アカウントID：',
    profBoundPatients: '登録済み受診者：',
    profPersonUnit: '名',
    profLangPrefix: '言語：',
    statUpcoming: '受診予定',
    statPendingPay: '未決済',
    statRefund: '返金処理中',
    adminCardTitle: '病院業務ルール管理',
    adminCardSub: '予約可能日数・事前決済・キャンセル返金・無断欠席ルール設定',
    accountInfoTitle: 'アカウント情報',
    wechatVerified: '認証済み',
    mobileLabel: '携帯番号',
    mobilePh: '携帯番号を入力（任意）',
    emailLabel: 'メール',
    emailPh: 'メールアドレス（任意）',
    langLabel: '表示言語',
    saveProfileBtn: 'プロフィールを保存',
    menuPatients: '受診者管理・本人確認',
    menuPatientsSub: '本人・家族登録、8種類の国際身分証対応',
    menuOrders: '予約履歴・電子受診票',
    menuOrdersSub: '進捗確認・QR受診コード・予約取消',
    menuTxns: '決済・返金明細',
    menuTxnsSub: '予約料の支払い・返金履歴を確認',
    menuDebug: 'デモ・デバッグコンソール',
    menuDebugSub: '障害注入・28機能ナビ・F01–F40ログ',
    langSwitchedToast: '日本語に切り替えました'
  }
};

function getLang() {
  try {
    const app = getApp();
    if (app && app.globalData && app.globalData.lang && DICTS[app.globalData.lang]) {
      return app.globalData.lang;
    }
    const saved = wx.getStorageSync(STORAGE_KEY);
    if (saved && DICTS[saved]) return saved;
  } catch (e) {}
  return 'zh-CN';
}

function setLang(code) {
  const valid = DICTS[code] ? code : 'zh-CN';
  try {
    const app = getApp();
    if (app && app.globalData) app.globalData.lang = valid;
    wx.setStorageSync(STORAGE_KEY, valid);
  } catch (e) {}
  applyTabBarLang(valid);
  return valid;
}

function getDict(code) {
  const c = code && DICTS[code] ? code : getLang();
  return DICTS[c] || DICTS['zh-CN'];
}

function applyTabBarLang(code) {
  const d = getDict(code);
  const items = [
    { index: 0, text: d.tabHome },
    { index: 1, text: d.tabOrders },
    { index: 2, text: d.tabMessages },
    { index: 3, text: d.tabProfile }
  ];
  items.forEach(item => {
    try {
      wx.setTabBarItem({ index: item.index, text: item.text, fail() {} });
    } catch (e) {}
  });
}

module.exports = {
  LANG_OPTIONS,
  getLang,
  setLang,
  getDict,
  applyTabBarLang
};
