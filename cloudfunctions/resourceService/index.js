const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const $ = db.command.aggregate;

const { invokeGateway, appendFlowLog } = require('./gatewayCore');
const { syncPlatformFromHis, syncScheduleSliceToD2 } = require('./hisSyncCore');
const {
  COLLECTIONS,
  isAdminAccount,
  formatDate,
  addDays,
  toBeijingIso,
  ok,
  fail
} = require('./common');

async function verifyAdminByOpenid(openid) {
  if (!openid) return null;
  const authRes = await db.collection(COLLECTIONS.USER_AUTH)
    .where({ auth_provider: 'wechat', auth_type: 'oauth', auth_identifier: openid, auth_status: 'active' })
    .limit(1)
    .get();
  if (!authRes.data || authRes.data.length === 0) return null;
  const accRes = await db.collection(COLLECTIONS.USER_ACCOUNT)
    .where({ user_id: authRes.data[0].user_id })
    .limit(1)
    .get();
  const acc = accRes.data && accRes.data[0];
  if (!acc || acc.account_status !== 'active') return null;
  return isAdminAccount(acc) ? acc : null;
}

async function loadBaseMeta() {
  const [hRes, cRes, dRes, docRes, dhRes, rRes] = await Promise.all([
    db.collection(COLLECTIONS.HOSPITAL).limit(100).get(),
    db.collection(COLLECTIONS.CAMPUS).limit(200).get(),
    db.collection(COLLECTIONS.DEPARTMENT).limit(1000).get(),
    db.collection(COLLECTIONS.DOCTOR).limit(1000).get(),
    db.collection(COLLECTIONS.DOCTOR_HOSPITAL).limit(1000).get(),
    db.collection(COLLECTIONS.BOOKING_RULE).limit(100).get()
  ]);
  return {
    hospitals: hRes.data || [],
    campuses: cRes.data || [],
    departments: dRes.data || [],
    doctors: docRes.data || [],
    doctorHospitals: dhRes.data || [],
    rules: rRes.data || []
  };
}

const DISEASE_DEPT_MAP = [
  { keywords: ['高血压', '冠心病', '胸闷', '心悸', '心律失常'], deptName: '心血管内科', tip: '心血管相关症状' },
  { keywords: ['胃痛', '胃炎', '胃溃疡', '反流', '幽门螺杆菌', '腹痛'], deptName: '消化内科', tip: '消化道相关症状' },
  { keywords: ['咳嗽', '哮喘', '肺结节', '气管炎', '胸痛'], deptName: '呼吸内科', tip: '呼吸道相关症状' },
  { keywords: ['湿疹', '痤疮', '皮炎', '荨麻疹', '过敏', '痘痘'], deptName: '皮肤科', tip: '皮肤相关症状' },
  { keywords: ['腰痛', '颈椎', '扭伤', '半月板', '关节', '骨折'], deptName: '骨科', tip: '骨关节与运动损伤' },
  { keywords: ['头痛', '头晕', '失眠', '偏头痛', '眩晕', '中风'], deptName: '神经内科', tip: '神经与睡眠相关症状' },
  { keywords: ['近视', '眼干', '干眼', '白内障', '青光眼', '视力'], deptName: '眼科', tip: '眼部相关症状' },
  { keywords: ['鼻炎', '鼻窦炎', '中耳炎', '耳鸣', '咽喉', '嗓子'], deptName: '耳鼻咽喉科', tip: '耳鼻喉相关症状' },
  { keywords: ['儿科', '发烧', '小儿', '儿童', '发育'], deptName: '儿科', tip: '儿童常见疾病与发育评估' },
  { keywords: ['产检', '孕期', '妊娠', '妇科'], deptName: '妇产科', tip: '妇产与围产保健' },
  { keywords: ['糖尿病', '血糖', '甲状腺', '甲亢', '甲减', '痛风', '尿酸'], deptName: '内分泌科', tip: '内分泌与代谢相关症状' },
  { keywords: ['肾炎', '蛋白尿', '血尿', '肾病', '水肿'], deptName: '肾内科', tip: '肾脏与泌尿内科相关症状' },
  { keywords: ['牙痛', '智齿', '拔牙', '补牙', '牙周', '正畸', '口腔'], deptName: '口腔科', tip: '口腔与牙齿诊疗' },
  { keywords: ['胆囊', '乳腺', '结石', '外科', '阑尾', '疝气'], deptName: '普通外科', tip: '普通外科与微创诊疗' },
  { keywords: ['肾结石', '前列腺', '尿频', '尿急', '泌尿'], deptName: '泌尿外科', tip: '泌尿系统与结石诊疗' },
  { keywords: ['中医', '调理', '脾胃', '针灸', '推拿', '亚健康'], deptName: '中医科', tip: '中医辨证与亚健康调护' },
  { keywords: ['康复', '理疗', '中风康复', '术后康复'], deptName: '康复医学科', tip: '功能康复与物理治疗' },
  { keywords: ['体检', '感冒', '发热', '全科', '慢病'], deptName: '全科医学科', tip: '常见病综合诊疗' }
];

const HOT_KEYWORDS = ['高血压', '咳嗽', '失眠', '鼻炎', '湿疹', '糖尿病', '智齿', '中医调理', '儿科', '陈明远'];
const POPULAR_DEPTS = ['心血管内科', '消化内科', '呼吸内科', '神经内科', '内分泌科', '皮肤科', '骨科', '眼科', '口腔科', '妇产科', '儿科', '中医科'];
const ZJ_CITY_ORDER = ['杭州市', '宁波市', '温州市', '嘉兴市', '湖州市', '绍兴市', '金华市', '衢州市', '舟山市', '台州市', '丽水市'];

function matchDiseaseRecommendation(kw) {
  if (!kw) return null;
  for (const rule of DISEASE_DEPT_MAP) {
    const hit = rule.keywords.find(k => kw.includes(k) || k.includes(kw));
    if (hit) {
      return { keyword: hit, deptName: rule.deptName, tip: rule.tip };
    }
  }
  return null;
}

function getLatestRuleMap(rules) {
  const map = {};
  for (const r of rules) {
    if (!map[r.hospital_id] || r.version_no > map[r.hospital_id].version_no) {
      map[r.hospital_id] = r;
    }
  }
  return map;
}

exports.main = async (event) => {
  try {
    const { action, payload = {} } = event || {};

    // 1. 首页：地区列表 + 医院筛选/排序 + 全局多条件搜索（医院/科室/医生/疾病）
    if (action === 'getHomeData' || action === 'searchResources') {
      const { city = '', keyword = '', sortBy = 'default', hospitalType = '' } = payload;
      const meta = await loadBaseMeta();
      const ruleMap = getLatestRuleMap(meta.rules);

      const citiesSet = new Set();
      meta.campuses.forEach(c => { if (c.city) citiesSet.add(c.city); });
      const orderedCities = Array.from(citiesSet).sort((a, b) => {
        const ia = ZJ_CITY_ORDER.indexOf(a);
        const ib = ZJ_CITY_ORDER.indexOf(b);
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      });
      const cities = ['全部城市', ...orderedCities];

      const kw = String(keyword || '').trim().toLowerCase();

      // 统计每家医院的近期可用排班数量与最低挂号费（服务端 MongoDB 聚合，毫秒级完成）
      const today = formatDate(new Date());
      const aggRes = await db.collection(COLLECTIONS.SCHEDULE)
        .aggregate()
        .match({
          visit_date: _.gte(today),
          source_status: 'available',
          remaining_count: _.gt(0)
        })
        .group({
          _id: '$hospital_id',
          totalRemaining: $.sum('$remaining_count'),
          availableSlots: $.sum(1),
          minFee: $.min('$registration_fee')
        })
        .limit(100)
        .end();

      const hospStats = {};
      for (const row of (aggRes.list || [])) {
        hospStats[row._id] = {
          totalRemaining: row.totalRemaining || 0,
          availableSlots: row.availableSlots || 0,
          minFee: row.minFee !== undefined && row.minFee !== null ? row.minFee : 0
        };
      }

      // 组装医院列表
      let hospitals = meta.hospitals.map(h => {
        const hCampuses = meta.campuses.filter(c => c.hospital_id === h.hospital_id);
        const hDepts = meta.departments.filter(d => d.hospital_id === h.hospital_id);
        const rule = ruleMap[h.hospital_id] || null;
        const st = hospStats[h.hospital_id] || { totalRemaining: 0, availableSlots: 0, minFee: 0 };
        const matchedCity = !city || city === '全部城市' || hCampuses.some(c => c.city === city);
        return {
          ...h,
          campuses: hCampuses,
          campus_names: hCampuses.map(c => c.campus_name).join(' / '),
          cities: Array.from(new Set(hCampuses.map(c => c.city))),
          department_count: hDepts.length,
          department_preview: Array.from(new Set(hDepts.map(d => d.department_name))).slice(0, 4),
          need_prepay: rule ? rule.payment_timeout_minutes > 0 : true,
          refund_ratio: rule ? rule.refund_ratio : 1,
          available_slots: st.availableSlots,
          total_remaining: st.totalRemaining,
          min_fee: st.minFee === Infinity ? 0 : st.minFee,
          _matchedCity: matchedCity
        };
      }).filter(h => h._matchedCity);

      if (hospitalType && hospitalType !== 'all') {
        hospitals = hospitals.filter(h => h.hospital_type === hospitalType);
      }

      if (kw) {
        hospitals = hospitals.filter(h => {
          const inHosp = (h.hospital_name + (h.introduction || '') + h.campus_names).toLowerCase().includes(kw);
          const inDepts = meta.departments
            .filter(d => d.hospital_id === h.hospital_id)
            .some(d => (d.department_name + (d.introduction || '')).toLowerCase().includes(kw));
          return inHosp || inDepts;
        });
      }

      if (sortBy === 'remaining') {
        hospitals.sort((a, b) => b.total_remaining - a.total_remaining);
      } else if (sortBy === 'fee_asc') {
        hospitals.sort((a, b) => a.min_fee - b.min_fee);
      }

      // 若有搜索关键词，同时返回症状推荐科室、匹配的科室和医生
      let matchedDoctors = [];
      let matchedDepartments = [];
      let recommendedDepartment = null;
      if (kw) {
        const hospMap = {};
        meta.hospitals.forEach(h => { hospMap[h.hospital_id] = h; });
        const campMap = {};
        meta.campuses.forEach(c => { campMap[`${c.hospital_id}__${c.campus_id}`] = c; });

        const rec = matchDiseaseRecommendation(kw);
        if (rec) {
          const recDepts = meta.departments.filter(d => {
            const camp = campMap[`${d.hospital_id}__${d.campus_id}`];
            const cityOk = !city || city === '全部城市' || (camp && camp.city === city);
            return cityOk && d.department_name === rec.deptName;
          }).map(d => ({
            ...d,
            hospital_name: hospMap[d.hospital_id] ? hospMap[d.hospital_id].hospital_name : '',
            campus_name: campMap[`${d.hospital_id}__${d.campus_id}`] ? campMap[`${d.hospital_id}__${d.campus_id}`].campus_name : ''
          }));
          recommendedDepartment = { ...rec, departments: recDepts };
        }

        matchedDepartments = meta.departments.filter(d => {
          const camp = campMap[`${d.hospital_id}__${d.campus_id}`];
          const cityOk = !city || city === '全部城市' || (camp && camp.city === city);
          return cityOk && (d.department_name + (d.introduction || '')).toLowerCase().includes(kw);
        }).map(d => ({
          ...d,
          hospital_name: hospMap[d.hospital_id] ? hospMap[d.hospital_id].hospital_name : '',
          campus_name: campMap[`${d.hospital_id}__${d.campus_id}`] ? campMap[`${d.hospital_id}__${d.campus_id}`].campus_name : ''
        }));

        matchedDoctors = meta.doctors.filter(doc =>
          (doc.doctor_name + doc.professional_title + (doc.specialty || '') + (doc.introduction || '')).toLowerCase().includes(kw)
        ).map(doc => {
          const links = meta.doctorHospitals.filter(dh => dh.doctor_id === doc.doctor_id);
          const hospNames = links.map(l => hospMap[l.hospital_id] ? hospMap[l.hospital_id].hospital_name : '').filter(Boolean);
          return {
            ...doc,
            hospitals: links.map(l => ({
              hospital_id: l.hospital_id,
              his_doctor_code: l.his_doctor_code,
              hospital_name: hospMap[l.hospital_id] ? hospMap[l.hospital_id].hospital_name : ''
            })),
            hospital_names: hospNames.join('、')
          };
        });
        matchedDepartments = matchedDepartments.slice(0, 24);
        matchedDoctors = matchedDoctors.slice(0, 24);
      }

      return ok({
        cities,
        hospitals,
        matchedDoctors,
        matchedDepartments,
        recommendedDepartment,
        hotKeywords: HOT_KEYWORDS,
        popularDepts: POPULAR_DEPTS
      });
    }

    // 2. 医院详情（院区列表、各院区科室列表、最新医院业务规则）
    if (action === 'getHospitalDetail') {
      const { hospital_id } = payload;
      const [hRes, cRes, dRes, rRes] = await Promise.all([
        db.collection(COLLECTIONS.HOSPITAL).where({ hospital_id }).limit(1).get(),
        db.collection(COLLECTIONS.CAMPUS).where({ hospital_id }).limit(100).get(),
        db.collection(COLLECTIONS.DEPARTMENT).where({ hospital_id }).limit(100).get(),
        db.collection(COLLECTIONS.BOOKING_RULE).where({ hospital_id }).orderBy('version_no', 'desc').limit(1).get()
      ]);
      if (!hRes.data || hRes.data.length === 0) {
        return fail('未找到该医院信息');
      }
      const campuses = (cRes.data || []).map(c => ({
        ...c,
        departments: (dRes.data || []).filter(d => d.campus_id === c.campus_id)
      }));
      return ok({
        hospital: hRes.data[0],
        campuses,
        booking_rule: (rRes.data && rRes.data[0]) || null
      });
    }

    // 3. 查询科室或医生未来两周实时排班（先向 Mock HIS 同步最新余号，并刷新平台 schedule 副本）
    if (action === 'getSchedules') {
      const { hospital_id, campus_id, department_id, doctor_id } = payload;
      const today = formatDate(new Date());
      const endDate = addDays(today, 13);

      let hisQuery = { start_date: today, end_date: endDate };
      if (hospital_id) hisQuery.hospital_id = hospital_id;
      if (campus_id) hisQuery.campus_id = campus_id;
      if (department_id) hisQuery.department_id = department_id;

      // 若按 doctor_id 查，先通过 doctor_hospital 找对应医院与 his_doctor_code
      let dhFilter = null;
      if (doctor_id) {
        const dhRes = await db.collection(COLLECTIONS.DOCTOR_HOSPITAL)
          .where(hospital_id ? { doctor_id: Number(doctor_id), hospital_id } : { doctor_id: Number(doctor_id) })
          .get();
        dhFilter = dhRes.data || [];
        if (dhFilter.length === 1) {
          hisQuery.hospital_id = dhFilter[0].hospital_id;
          hisQuery.his_doctor_code = dhFilter[0].his_doctor_code;
        } else if (dhFilter.length > 1) {
          hisQuery.his_doctor_codes = dhFilter.map(x => x.his_doctor_code);
        }
      }

      // 实时拉取排班与余号（对应 F10/F11），并将最新快照回写刷新平台 D2 schedule 副本（对应 F38）
      const hisRes = await invokeGateway(db, 'hisQuerySchedules', hisQuery);
      let hisSchedules = (hisRes && hisRes.data && hisRes.data.schedules) || [];
      const syncedAt = (hisRes && hisRes.data && hisRes.data.synced_at) || new Date().toISOString();
      await syncScheduleSliceToD2(db, hisSchedules, syncedAt);

      if (dhFilter && dhFilter.length > 1) {
        const pairSet = new Set(dhFilter.map(x => `${x.hospital_id}__${x.his_doctor_code}`));
        hisSchedules = hisSchedules.filter(s => pairSet.has(`${s.hospital_id}__${s.his_doctor_code}`));
      }

      // 读取元数据组装前端完整上下文（医院-院区-科室-医生-规则）
      const meta = await loadBaseMeta();
      const hospMap = {};
      meta.hospitals.forEach(h => { hospMap[h.hospital_id] = h; });
      const campMap = {};
      meta.campuses.forEach(c => { campMap[`${c.hospital_id}__${c.campus_id}`] = c; });
      const deptMap = {};
      meta.departments.forEach(d => { deptMap[`${d.hospital_id}__${d.campus_id}__${d.department_id}`] = d; });
      const docMap = {};
      meta.doctors.forEach(d => { docMap[d.doctor_id] = d; });
      const dhMap = {};
      meta.doctorHospitals.forEach(dh => { dhMap[`${dh.hospital_id}__${dh.his_doctor_code}`] = dh.doctor_id; });
      const ruleMap = getLatestRuleMap(meta.rules);

      // 标记当日已过停挂时间的排班（门诊结束前30分钟停止线上挂号）
      const nowMs = Date.now();
      const annotatedSchedules = hisSchedules.map(s => {
        const endIso = toBeijingIso(s.visit_date, s.end_time);
        const isExpired = nowMs >= (new Date(endIso).getTime() - 30 * 60 * 1000);
        return { ...s, is_expired: isExpired };
      });

      // 生成未来 14 天日期条
      const dateList = [];
      const weekNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
      for (let i = 0; i < 14; i++) {
        const dStr = addDays(today, i);
        const dt = new Date(`${dStr}T00:00:00+08:00`);
        const daySlots = annotatedSchedules.filter(s => s.visit_date === dStr);
        const hasAvailable = daySlots.some(s => !s.is_expired && s.source_status === 'available' && s.remaining_count > 0);
        dateList.push({
          date: dStr,
          shortDate: dStr.slice(5),
          weekLabel: i === 0 ? '今天' : (i === 1 ? '明天' : weekNames[dt.getDay()]),
          hasSchedule: daySlots.length > 0,
          hasAvailable
        });
      }

      const enriched = annotatedSchedules.map(s => {
        const docId = dhMap[`${s.hospital_id}__${s.his_doctor_code}`];
        const doc = docMap[docId] || {};
        const hosp = hospMap[s.hospital_id] || {};
        const camp = campMap[`${s.hospital_id}__${s.campus_id}`] || {};
        const dept = deptMap[`${s.hospital_id}__${s.campus_id}__${s.department_id}`] || {};
        const rule = ruleMap[s.hospital_id] || null;
        return {
          ...s,
          synced_at: syncedAt,
          period_label: s.start_time < '12:30:00' ? '上午' : '下午',
          time_range: `${s.start_time.slice(0, 5)}-${s.end_time.slice(0, 5)}`,
          doctor_id: docId || null,
          doctor_name: doc.doctor_name || '专家门诊',
          professional_title: doc.professional_title || '',
          specialty: doc.specialty || '',
          doctor_introduction: doc.introduction || '',
          hospital_name: hosp.hospital_name || '',
          hospital_level: hosp.hospital_level || '',
          campus_name: camp.campus_name || '',
          campus_address: camp.address || '',
          department_name: dept.department_name || '',
          rule_id: rule ? rule.rule_id : null,
          booking_rule: rule
        };
      });

      return ok({
        dateList,
        schedules: enriched,
        synced_at: syncedAt
      });
    }

    // 4. 医生主页详情（含多点执业的所有出诊医院）
    if (action === 'getDoctorDetail') {
      const { doctor_id } = payload;
      const docRes = await db.collection(COLLECTIONS.DOCTOR)
        .where({ doctor_id: Number(doctor_id) })
        .limit(1)
        .get();
      if (!docRes.data || docRes.data.length === 0) {
        return fail('未找到医生信息');
      }
      const dhRes = await db.collection(COLLECTIONS.DOCTOR_HOSPITAL)
        .where({ doctor_id: Number(doctor_id) })
        .get();
      const hospIds = (dhRes.data || []).map(x => x.hospital_id);
      const hospRes = hospIds.length > 0
        ? await db.collection(COLLECTIONS.HOSPITAL).where({ hospital_id: _.in(hospIds) }).get()
        : { data: [] };
      const hospMap = {};
      (hospRes.data || []).forEach(h => { hospMap[h.hospital_id] = h; });

      return ok({
        doctor: docRes.data[0],
        practices: (dhRes.data || []).map(dh => ({
          ...dh,
          hospital_name: hospMap[dh.hospital_id] ? hospMap[dh.hospital_id].hospital_name : '',
          hospital_level: hospMap[dh.hospital_id] ? hospMap[dh.hospital_id].hospital_level : ''
        }))
      });
    }

    // 5. 平台主动向 Mock HIS 同步医院目录、规则与排班副本（对应 F10/F11 -> F38）
    if (action === 'syncFromHis') {
      const syncResult = await syncPlatformFromHis(db, { forceResetCopies: false });
      return ok(
        syncResult,
        `已从 HIS 同步 ${syncResult.counts.hospitals} 家医院、${syncResult.counts.campuses} 个院区、${syncResult.counts.departments} 个科室、${syncResult.counts.bookingRules} 套规则及 ${syncResult.counts.schedulesSynced} 条排班（归并 ${syncResult.counts.doctors} 位跨院统一医生）。`
      );
    }

    // ==================== 6. 管理员接口：查询医院列表及目标医院业务规则（含历史版本） ====================
    if (action === 'adminGetHospitalRules') {
      const wxContext = cloud.getWXContext();
      const openid = wxContext.OPENID || (event && event._testOpenid) || null;
      const adminAcc = await verifyAdminByOpenid(openid);
      if (!adminAcc) {
        return fail('无权访问：仅系统管理员可配置医院业务规则。', 403);
      }

      const hospRes = await db.collection(COLLECTIONS.HOSPITAL).limit(100).get();
      const hospitals = (hospRes.data || []).map(h => ({
        hospital_id: h.hospital_id,
        hospital_name: h.hospital_name,
        hospital_level: h.hospital_level,
        hospital_type: h.hospital_type
      }));
      if (hospitals.length === 0) {
        return fail('暂无已接入医院数据');
      }
      const targetHospitalId = payload.hospital_id || hospitals[0].hospital_id;
      const rulesRes = await db.collection(COLLECTIONS.BOOKING_RULE)
        .where({ hospital_id: targetHospitalId })
        .orderBy('version_no', 'desc')
        .limit(30)
        .get();
      const historyRules = rulesRes.data || [];

      return ok({
        admin_user_id: adminAcc.user_id,
        hospitals,
        selected_hospital_id: targetHospitalId,
        current_rule: historyRules[0] || null,
        history_rules: historyRules
      });
    }

    // ==================== 7. 管理员接口：发布医院业务规则新版本（完整15字段校验 + 实时同步生效） ====================
    if (action === 'adminSaveBookingRule') {
      const wxContext = cloud.getWXContext();
      const openid = wxContext.OPENID || (event && event._testOpenid) || null;
      const adminAcc = await verifyAdminByOpenid(openid);
      if (!adminAcc) {
        return fail('无权操作：仅系统管理员可修改医院业务规则。', 403);
      }

      const { hospital_id } = payload;
      if (!hospital_id) return fail('请先选择目标医院');

      const hospRes = await db.collection(COLLECTIONS.HOSPITAL).where({ hospital_id }).limit(1).get();
      if (!hospRes.data || hospRes.data.length === 0) return fail('未找到所选医院信息');
      const hosp = hospRes.data[0];

      // 严格校验医院业务规则表（booking_rule）全部 15 个可配置字段
      const bookingDays = parseInt(payload.booking_days, 10);
      if (!Number.isInteger(bookingDays) || bookingDays < 1 || bookingDays > 90) {
        return fail('「可预约天数」须为 1 至 90 之间的整数');
      }

      const bookingRestrictionsRaw = payload.booking_restrictions !== undefined && payload.booking_restrictions !== null
        ? String(payload.booking_restrictions).trim()
        : '';
      if (bookingRestrictionsRaw.length > 500) {
        return fail('「预约限制说明」不能超过 500 字');
      }

      const paymentTimeout = parseInt(payload.payment_timeout_minutes, 10);
      if (!Number.isInteger(paymentTimeout) || paymentTimeout < 0 || paymentTimeout > 1440) {
        return fail('「限时支付分钟数」须为 0 至 1440 之间的整数（0 表示免预付到院缴费）');
      }

      const cancelRuleType = String(payload.cancel_rule_type || '');
      if (!['before_start', 'visit_day_start'].includes(cancelRuleType)) {
        return fail('请选择正确的最晚取消时间规则（开诊前截止 或 就诊当天零点前）');
      }

      const cancelLeadMinutes = cancelRuleType === 'visit_day_start'
        ? 0
        : parseInt(payload.cancel_lead_minutes, 10);
      if (!Number.isInteger(cancelLeadMinutes) || cancelLeadMinutes < 0 || cancelLeadMinutes > 10080) {
        return fail('「提前取消分钟数」须为 0 至 10080 之间的整数');
      }

      const refundAllowed = Boolean(payload.refund_allowed);
      const refundRatioNum = Number(payload.refund_ratio);
      if (Number.isNaN(refundRatioNum) || refundRatioNum < 0 || refundRatioNum > 1) {
        return fail('「可退比例」须为 0 至 1 之间的数值（如 1 表示全额、0.8 表示退80%）');
      }
      const refundRatio = refundAllowed ? Math.round(refundRatioNum * 10000) / 10000 : 0;

      const refundConditionsRaw = payload.refund_conditions !== undefined && payload.refund_conditions !== null
        ? String(payload.refund_conditions).trim()
        : '';
      if (refundConditionsRaw.length > 500) {
        return fail('「其他退费条件」不能超过 500 字');
      }

      let effectiveAtIso = new Date().toISOString();
      if (payload.effective_at) {
        const parsedEff = new Date(payload.effective_at);
        if (Number.isNaN(parsedEff.getTime())) {
          return fail('「规则生效时间」格式不正确');
        }
        effectiveAtIso = parsedEff.toISOString();
      }

      const noShowLimit = parseInt(payload.no_show_limit, 10);
      if (!Number.isInteger(noShowLimit) || noShowLimit < 1 || noShowLimit > 50) {
        return fail('「爽约次数上限」须为 1 至 50 之间的正整数（默认 3）');
      }

      let noShowWindowDays = null;
      if (payload.no_show_window_days !== '' && payload.no_show_window_days !== null && payload.no_show_window_days !== undefined) {
        const w = parseInt(payload.no_show_window_days, 10);
        if (!Number.isInteger(w) || w < 1 || w > 3650) {
          return fail('「爽约统计周期（天）」须为正整数，或留空表示累计全部有效记录');
        }
        noShowWindowDays = w;
      }

      const blacklistDurationDays = parseInt(payload.blacklist_duration_days, 10);
      if (!Number.isInteger(blacklistDurationDays) || blacklistDurationDays < 1 || blacklistDurationDays > 3650) {
        return fail('「黑名单限制期限（天）」须为正整数');
      }

      const noShowScope = String(payload.no_show_scope || 'hospital');
      if (!['hospital', 'platform'].includes(noShowScope)) {
        return fail('请选择正确的爽约统计与限制范围（仅限本院 或 全平台通用）');
      }

      const lateCancelAsViolation = Boolean(payload.late_cancel_as_violation);
      const otherViolationRaw = payload.other_violation_rules !== undefined && payload.other_violation_rules !== null
        ? String(payload.other_violation_rules).trim()
        : '';
      if (otherViolationRaw.length > 1000) {
        return fail('「其他违约处罚规则」不能超过 1000 字');
      }

      // 读取当前最新版本与全局最大 rule_id，按版本递增写入新记录（保留历史规则快照供旧订单追溯）
      const [curRulesRes, maxRuleRes] = await Promise.all([
        db.collection(COLLECTIONS.BOOKING_RULE)
          .where({ hospital_id })
          .orderBy('version_no', 'desc')
          .limit(30)
          .get(),
        db.collection(COLLECTIONS.BOOKING_RULE)
          .orderBy('rule_id', 'desc')
          .limit(1)
          .get()
      ]);
      const prevRule = (curRulesRes.data && curRulesRes.data[0]) || null;
      const nextVersionNo = prevRule ? Number(prevRule.version_no || 0) + 1 : 1;
      const maxRuleId = (maxRuleRes.data && maxRuleRes.data[0] && Number(maxRuleRes.data[0].rule_id)) || 9000;
      const nextRuleId = maxRuleId + 1;

      const newRule = {
        rule_id: nextRuleId,
        hospital_id,
        version_no: nextVersionNo,
        booking_days: bookingDays,
        booking_restrictions: bookingRestrictionsRaw || null,
        payment_timeout_minutes: paymentTimeout,
        cancel_rule_type: cancelRuleType,
        cancel_lead_minutes: cancelLeadMinutes,
        refund_allowed: refundAllowed,
        refund_ratio: refundRatio,
        refund_conditions: refundConditionsRaw || null,
        effective_at: effectiveAtIso,
        no_show_limit: noShowLimit,
        no_show_window_days: noShowWindowDays,
        blacklist_duration_days: blacklistDurationDays,
        no_show_scope: noShowScope,
        late_cancel_as_violation: lateCancelAsViolation,
        other_violation_rules: otherViolationRaw || null
      };

      await db.collection(COLLECTIONS.BOOKING_RULE).add({ data: newRule });

      // 同步更新院端目录中的规则配置；若预付模式（0 vs >0）发生变化，同步刷新该院未来排班的 need_prepay 标志
      const today = formatDate(new Date());
      const prevNeedPrepay = prevRule ? Number(prevRule.payment_timeout_minutes || 0) > 0 : true;
      const nextNeedPrepay = paymentTimeout > 0;
      const syncTasks = [
        db.collection(COLLECTIONS.MOCK_HIS_CATALOG)
          .where({ hospital_id })
          .update({ data: { booking_rule: newRule, updated_at: new Date().toISOString() } }),
        appendFlowLog(db, {
          dir: 'mid',
          target: '规则管理',
          flow: 'F38',
          text: `管理员发布「${hosp.hospital_name}」业务规则 v${nextVersionNo}（预付${paymentTimeout}分/退费${Math.round(refundRatio * 100)}%/爽约上限${noShowLimit}次）`
        })
      ];
      let schedulesSynced = false;
      if (prevNeedPrepay !== nextNeedPrepay) {
        schedulesSynced = true;
        syncTasks.push(
          db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
            .where({ hospital_id, visit_date: _.gte(today) })
            .update({ data: { need_prepay: nextNeedPrepay } }),
          db.collection(COLLECTIONS.SCHEDULE)
            .where({ hospital_id, visit_date: _.gte(today) })
            .update({ data: { need_prepay: nextNeedPrepay } })
        );
      }
      await Promise.all(syncTasks);

      return ok({
        rule: newRule,
        history_rules: [newRule, ...(curRulesRes.data || [])],
        schedules_prepay_synced: schedulesSynced
      }, `已发布「${hosp.hospital_name}」业务规则 v${nextVersionNo}，新规则已实时生效！`);
    }

    return fail('暂不支持该查询，请稍后再试。');
  } catch (err) {
    console.error('resourceService error:', err);
    return fail('医院及号源加载失败，请下拉刷新重试。', 500);
  }
};
