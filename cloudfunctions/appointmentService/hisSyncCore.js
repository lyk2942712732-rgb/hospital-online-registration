// 平台侧医疗资源同步引擎（对应 PPT 数据流 F10/F11 -> F38）
// 职责：通过标准 HIS 接口拉取医院/院区/科室/规则/排班副本写入平台 D2，并按医师执业证号完成跨医院医生归并
const { invokeGateway } = require('./gatewayCore');
const { COLLECTIONS, formatDate, addDays } = require('./common');

async function clearCollection(db, colName) {
  const _ = db.command;
  await db.collection(colName).where({ _id: _.exists(true) }).remove();
}

async function addInBatches(db, colName, docs, batchSize = 50) {
  if (!docs || docs.length === 0) return;
  const tasks = [];
  for (let i = 0; i < docs.length; i += batchSize) {
    tasks.push(db.collection(colName).add({ data: docs.slice(i, i + batchSize) }));
  }
  await Promise.all(tasks);
}

// 依据国家医师执业证号 license_no 生成确定性平台 doctor_id（绝不仅按姓名合并）
function resolveDoctorIdByLicense(licenseNo, indexFallback) {
  const m = String(licenseNo || '').match(/(\d{4})$/);
  if (m) return 10000 + Number(m[1]);
  return 10001 + indexFallback;
}

// 阶段 A：仅同步医院/院区/科室/归并医生/业务规则副本（并清空旧 schedule 副本），耗时 < 0.7s
async function syncCatalogFromHis(db, options = {}) {
  const { clearSchedules = true } = options;
  const catRes = await invokeGateway(db, 'hisGetHospitalCatalog', {});
  const catalogs = (catRes && catRes.data && catRes.data.catalogs) || [];
  const syncedAt = new Date().toISOString();

  if (catalogs.length === 0) {
    throw new Error('HIS 尚未初始化医院目录，请先初始化院端源数据。');
  }

  const clearTasks = [
    clearCollection(db, COLLECTIONS.HOSPITAL),
    clearCollection(db, COLLECTIONS.CAMPUS),
    clearCollection(db, COLLECTIONS.DEPARTMENT),
    clearCollection(db, COLLECTIONS.DOCTOR),
    clearCollection(db, COLLECTIONS.DOCTOR_HOSPITAL),
    clearCollection(db, COLLECTIONS.BOOKING_RULE)
  ];
  if (clearSchedules) {
    clearTasks.push(clearCollection(db, COLLECTIONS.SCHEDULE));
  }
  await Promise.all(clearTasks);

  const hospitals = [];
  const campuses = [];
  const departments = [];
  const bookingRules = [];
  const doctorByLicense = new Map();
  const doctorHospitals = [];

  let docSeq = 0;
  for (const hc of catalogs) {
    if (hc.hospital) hospitals.push(hc.hospital);
    if (Array.isArray(hc.campuses)) campuses.push(...hc.campuses);
    if (Array.isArray(hc.departments)) departments.push(...hc.departments);
    if (hc.booking_rule) bookingRules.push(hc.booking_rule);

    for (const hd of (hc.his_doctors || [])) {
      const lic = hd.license_no || `${hd.hospital_id}_${hd.his_doctor_code}`;
      if (!doctorByLicense.has(lic)) {
        const docId = resolveDoctorIdByLicense(lic, docSeq++);
        doctorByLicense.set(lic, {
          doctor_id: docId,
          doctor_name: hd.doctor_name,
          professional_title: hd.professional_title,
          specialty: hd.specialty || null,
          introduction: hd.introduction || null
        });
      }
      const unifiedDoc = doctorByLicense.get(lic);
      doctorHospitals.push({
        hospital_id: hd.hospital_id,
        his_doctor_code: hd.his_doctor_code,
        doctor_id: unifiedDoc.doctor_id
      });
    }
  }
  const doctors = Array.from(doctorByLicense.values());

  await Promise.all([
    addInBatches(db, COLLECTIONS.HOSPITAL, hospitals),
    addInBatches(db, COLLECTIONS.CAMPUS, campuses),
    addInBatches(db, COLLECTIONS.DEPARTMENT, departments),
    addInBatches(db, COLLECTIONS.DOCTOR, doctors),
    addInBatches(db, COLLECTIONS.DOCTOR_HOSPITAL, doctorHospitals),
    addInBatches(db, COLLECTIONS.BOOKING_RULE, bookingRules)
  ]);

  return {
    synced_at: syncedAt,
    hospital_ids: hospitals.map(h => h.hospital_id),
    counts: {
      hospitals: hospitals.length,
      campuses: campuses.length,
      departments: departments.length,
      doctors: doctors.length,
      doctorHospitals: doctorHospitals.length,
      bookingRules: bookingRules.length
    }
  };
}

// 阶段 B：按医院分片同步排班副本到平台 schedule 表（每片 3 家医院，耗时 < 0.6s）
async function syncSchedulesChunkFromHis(db, options = {}) {
  const { hospital_ids = [], clearExistingForChunk = false } = options;
  const today = formatDate(new Date());
  const endDate = addDays(today, 13);
  const _ = db.command;

  const schRes = await invokeGateway(db, 'hisQuerySchedules', {
    hospital_ids,
    start_date: today,
    end_date: endDate
  });
  const hisSchedules = (schRes && schRes.data && schRes.data.schedules) || [];
  const syncedAt = (schRes && schRes.data && schRes.data.synced_at) || new Date().toISOString();

  if (clearExistingForChunk && hospital_ids.length > 0) {
    await db.collection(COLLECTIONS.SCHEDULE).where({ hospital_id: _.in(hospital_ids) }).remove();
  }

  const copyDocs = hisSchedules.map(s => ({
    hospital_id: s.hospital_id,
    schedule_id: s.schedule_id,
    his_doctor_code: s.his_doctor_code,
    campus_id: s.campus_id,
    department_id: s.department_id,
    visit_date: s.visit_date,
    start_time: s.start_time,
    end_time: s.end_time,
    room_name: s.room_name,
    registration_fee: s.registration_fee,
    total_count: s.total_count,
    remaining_count: s.remaining_count,
    need_prepay: s.need_prepay,
    source_status: s.source_status,
    synced_at: syncedAt
  }));

  await addInBatches(db, COLLECTIONS.SCHEDULE, copyDocs, 50);

  return {
    synced_at: syncedAt,
    hospital_ids,
    schedulesSynced: copyDocs.length
  };
}

// 兼容全量同步接口
async function syncPlatformFromHis(db, options = {}) {
  const catResult = await syncCatalogFromHis(db, { clearSchedules: true });
  const ids = catResult.hospital_ids || [];
  const CHUNK = 5;
  let totalSch = 0;
  for (let i = 0; i < ids.length; i += CHUNK) {
    const r = await syncSchedulesChunkFromHis(db, { hospital_ids: ids.slice(i, i + CHUNK) });
    totalSch += r.schedulesSynced;
  }
  return {
    synced_at: catResult.synced_at,
    counts: {
      ...catResult.counts,
      schedulesSynced: totalSch
    }
  };
}

// F38：单次排班实时查询后，把 HIS 返回的最新余号/状态/费用刷新回平台 schedule 副本
async function syncScheduleSliceToD2(db, hisSchedules, syncedAt) {
  if (!hisSchedules || hisSchedules.length === 0) return;
  const limited = hisSchedules.slice(0, 40);
  await Promise.all(limited.map(async (s) => {
    const found = await db.collection(COLLECTIONS.SCHEDULE)
      .where({ hospital_id: s.hospital_id, schedule_id: s.schedule_id })
      .limit(1)
      .get();
    const copyFields = {
      remaining_count: s.remaining_count,
      total_count: s.total_count,
      registration_fee: s.registration_fee,
      need_prepay: s.need_prepay,
      source_status: s.source_status,
      synced_at: syncedAt
    };
    if (found.data && found.data.length > 0) {
      await db.collection(COLLECTIONS.SCHEDULE).doc(found.data[0]._id).update({ data: copyFields });
    } else {
      await db.collection(COLLECTIONS.SCHEDULE).add({
        data: {
          hospital_id: s.hospital_id,
          schedule_id: s.schedule_id,
          his_doctor_code: s.his_doctor_code,
          campus_id: s.campus_id,
          department_id: s.department_id,
          visit_date: s.visit_date,
          start_time: s.start_time,
          end_time: s.end_time,
          room_name: s.room_name,
          ...copyFields
        }
      });
    }
  }));
}

module.exports = {
  syncCatalogFromHis,
  syncSchedulesChunkFromHis,
  syncPlatformFromHis,
  syncScheduleSliceToD2
};
