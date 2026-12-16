// 独立外部网关模块（Mock HIS + 模拟第三方支付/退款网关）
// 严格封装医院 HIS 内部主数据（医院档案/院区/科室/院内医生/规则/号源池）与支付流水，平台仅能通过标准接口调用
const { buildMockHisMasterData } = require('./mockHisCatalog');
const {
  COLLECTIONS,
  signPayload,
  genBizNo,
  roundMoney,
  ok,
  fail
} = require('./common');

async function appendFlowLog(db, { dir = 'out', target = '医院HIS', flow = 'F10', text = '', order_no = null }) {
  try {
    await db.collection(COLLECTIONS.MOCK_FLOW_LOG).add({
      data: {
        dir, // out | in | mid
        target,
        flow,
        text,
        order_no,
        created_at: new Date().toISOString()
      }
    });
  } catch (e) {
    // 日志记录不阻断主业务
  }
}

async function clearCol(db, colName) {
  const _ = db.command;
  await db.collection(colName).where({ _id: _.exists(true) }).remove();
}

async function getDebugConfig(db) {
  const res = await db.collection(COLLECTIONS.MOCK_DEBUG_CONFIG)
    .where({ config_key: 'global' })
    .limit(1)
    .get();
  if (res.data && res.data.length > 0) {
    return res.data[0];
  }
  return {
    config_key: 'global',
    hisVerifyMode: 'normal',
    hisLockMode: 'normal',
    hisConfirmMode: 'normal',
    payMode: 'normal',
    hisCancelMode: 'normal',
    refundMode: 'normal'
  };
}

async function setDebugConfig(db, patch) {
  const allowed = [
    'hisVerifyMode',
    'hisLockMode',
    'hisConfirmMode',
    'payMode',
    'hisCancelMode',
    'refundMode'
  ];
  const updateData = { updated_at: new Date().toISOString() };
  for (const k of allowed) {
    if (patch[k] !== undefined) updateData[k] = patch[k];
  }
  const res = await db.collection(COLLECTIONS.MOCK_DEBUG_CONFIG)
    .where({ config_key: 'global' })
    .limit(1)
    .get();
  if (res.data && res.data.length > 0) {
    await db.collection(COLLECTIONS.MOCK_DEBUG_CONFIG).doc(res.data[0]._id).update({ data: updateData });
  } else {
    await db.collection(COLLECTIONS.MOCK_DEBUG_CONFIG).add({
      data: {
        config_key: 'global',
        hisVerifyMode: 'normal',
        hisLockMode: 'normal',
        hisConfirmMode: 'normal',
        payMode: 'normal',
        hisCancelMode: 'normal',
        refundMode: 'normal',
        ...updateData
      }
    });
  }
  return await getDebugConfig(db);
}

async function syncScheduleCopy(db, hospital_id, schedule_id) {
  const hisRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
    .where({ hospital_id, schedule_id })
    .limit(1)
    .get();
  if (!hisRes.data || hisRes.data.length === 0) return null;
  const src = hisRes.data[0];
  const nowIso = new Date().toISOString();
  const copyFields = {
    remaining_count: src.remaining_count,
    total_count: src.total_count,
    registration_fee: src.registration_fee,
    need_prepay: src.need_prepay,
    source_status: src.source_status,
    synced_at: nowIso
  };
  const copyRes = await db.collection(COLLECTIONS.SCHEDULE)
    .where({ hospital_id, schedule_id })
    .limit(1)
    .get();
  if (copyRes.data && copyRes.data.length > 0) {
    await db.collection(COLLECTIONS.SCHEDULE).doc(copyRes.data[0]._id).update({ data: copyFields });
  }
  return { ...src, synced_at: nowIso };
}

function calcExpectedTime(startTime, seqNum) {
  const [h, m] = String(startTime || '08:00:00').split(':').map(Number);
  const totalMin = h * 60 + m + (seqNum - 1) * 10;
  const eh = String(Math.floor(totalMin / 60) % 24).padStart(2, '0');
  const em = String(totalMin % 60).padStart(2, '0');
  return `${eh}:${em}:00`;
}

async function invokeGateway(db, action, payload = {}) {
  const _ = db.command;
  const cfg = await getDebugConfig(db);

  if (action === 'getDebugConfig') {
    return ok(cfg);
  }
  if (action === 'setDebugConfig') {
    const updated = await setDebugConfig(db, payload);
    return ok(updated, '演示配置已更新');
  }
  if (action === 'listFlowLogs') {
    const res = await db.collection(COLLECTIONS.MOCK_FLOW_LOG)
      .orderBy('created_at', 'desc')
      .limit(60)
      .get();
    return ok({ list: res.data || [] });
  }
  if (action === 'clearFlowLogs') {
    await clearCol(db, COLLECTIONS.MOCK_FLOW_LOG);
    return ok({ cleared: true }, '已清空接口日志');
  }

  // ==================== HIS 分片初始化：仅写院端目录（配合分片排班初始化，彻底规避3秒超时） ====================
  if (action === 'hisBootstrapCatalogOnly') {
    const forceReset = Boolean(payload.forceReset);
    if (forceReset) {
      await Promise.all([
        clearCol(db, COLLECTIONS.MOCK_HIS_CATALOG),
        clearCol(db, COLLECTIONS.MOCK_HIS_SCHEDULE)
      ]);
    }
    const { hospitalCatalogs } = buildMockHisMasterData();
    await Promise.all([
      db.collection(COLLECTIONS.MOCK_HIS_CATALOG).add({ data: hospitalCatalogs }),
      setDebugConfig(db, {
        hisVerifyMode: 'normal',
        hisLockMode: 'normal',
        hisConfirmMode: 'normal',
        payMode: 'normal',
        hisCancelMode: 'normal',
        refundMode: 'normal'
      })
    ]);
    return ok({
      hospitals: hospitalCatalogs.length,
      hospital_ids: hospitalCatalogs.map(h => h.hospital_id)
    }, 'HIS 院端医院与医生档案已写入');
  }

  if (action === 'hisBootstrapSchedulesChunk') {
    const hospitalIds = Array.isArray(payload.hospital_ids) ? payload.hospital_ids : [];
    const { buildSchedulesForHospitals } = buildMockHisMasterData();
    const schedules = buildSchedulesForHospitals(hospitalIds);
    const BATCH = 50;
    const tasks = [];
    for (let i = 0; i < schedules.length; i += BATCH) {
      tasks.push(db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE).add({ data: schedules.slice(i, i + BATCH) }));
    }
    await Promise.all(tasks);
    return ok({ hospital_ids: hospitalIds, schedulesAdded: schedules.length });
  }

  // ==================== HIS 院端初始化（仅操作 HIS 内部账本，不碰平台表） ====================
  if (action === 'hisBootstrapHospitals') {
    const forceReset = Boolean(payload.forceReset);
    const existCat = await db.collection(COLLECTIONS.MOCK_HIS_CATALOG).limit(1).get();
    if (!forceReset && existCat.data && existCat.data.length > 0) {
      return ok({ alreadyBootstrapped: true }, 'Mock HIS 院端主数据已就绪');
    }
    if (forceReset) {
      await Promise.all([
        clearCol(db, COLLECTIONS.MOCK_HIS_CATALOG),
        clearCol(db, COLLECTIONS.MOCK_HIS_SCHEDULE)
      ]);
    }
    const { hospitalCatalogs, schedules } = buildMockHisMasterData();
    const BATCH = 50;
    if (forceReset) {
      const writeTasks = [
        db.collection(COLLECTIONS.MOCK_HIS_CATALOG).add({ data: hospitalCatalogs }),
        setDebugConfig(db, {
          hisVerifyMode: 'normal',
          hisLockMode: 'normal',
          hisConfirmMode: 'normal',
          payMode: 'normal',
          hisCancelMode: 'normal',
          refundMode: 'normal'
        })
      ];
      for (let i = 0; i < schedules.length; i += BATCH) {
        writeTasks.push(db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE).add({ data: schedules.slice(i, i + BATCH) }));
      }
      await Promise.all(writeTasks);
      return ok({
        alreadyBootstrapped: false,
        hospitals: hospitalCatalogs.length,
        schedulesAdded: schedules.length
      }, 'HIS 院端全量主数据初始化完成');
    }

    await Promise.all([
      ...hospitalCatalogs.map(async (hc) => {
        const found = await db.collection(COLLECTIONS.MOCK_HIS_CATALOG)
          .where({ hospital_id: hc.hospital_id })
          .limit(1)
          .get();
        if (found.data && found.data.length > 0) {
          await db.collection(COLLECTIONS.MOCK_HIS_CATALOG).doc(found.data[0]._id).update({ data: hc });
        } else {
          await db.collection(COLLECTIONS.MOCK_HIS_CATALOG).add({ data: hc });
        }
      }),
      setDebugConfig(db, {
        hisVerifyMode: 'normal',
        hisLockMode: 'normal',
        hisConfirmMode: 'normal',
        payMode: 'normal',
        hisCancelMode: 'normal',
        refundMode: 'normal'
      })
    ]);

    const existingSch = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE).field({ schedule_id: true }).limit(1000).get();
    const existSet = new Set((existingSch.data || []).map(s => s.schedule_id));
    const toInsert = schedules.filter(s => !existSet.has(s.schedule_id));
    const batches = [];
    for (let i = 0; i < toInsert.length; i += BATCH) {
      batches.push(db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE).add({ data: toInsert.slice(i, i + BATCH) }));
    }
    await Promise.all(batches);
    return ok({
      alreadyBootstrapped: false,
      hospitals: hospitalCatalogs.length,
      schedulesAdded: toInsert.length
    }, 'HIS 院端全量主数据初始化完成');
  }

  // ==================== HIS 对外标准接口：获取接入医院目录、科室、院内医生与规则 ====================
  if (action === 'hisGetHospitalCatalog') {
    const query = {};
    if (payload.hospital_id) query.hospital_id = payload.hospital_id;
    const res = await db.collection(COLLECTIONS.MOCK_HIS_CATALOG).where(query).limit(100).get();
    return ok({
      catalogs: res.data || [],
      fetched_at: new Date().toISOString()
    });
  }

  // ==================== HIS 院端内部演示操作：模拟医院侧临时停诊或放号/调价 ====================
  if (action === 'hisMutateScheduleDemo') {
    const { hospital_id = 'HOSP_ZJ_ZY1', mode = 'toggle_stop' } = payload;
    const schRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
      .where({ hospital_id, his_doctor_code: 'ZY1_D001' })
      .orderBy('visit_date', 'asc')
      .orderBy('start_time', 'asc')
      .limit(4)
      .get();
    const target = (schRes.data || [])[1] || (schRes.data || [])[0];
    if (!target) return fail('Mock HIS 中未找到可供变更演示的排班。');

    let patch = {};
    let desc = '';
    if (mode === 'toggle_stop') {
      const nextStopped = target.source_status !== 'stopped';
      patch = {
        source_status: nextStopped ? 'stopped' : 'available',
        remaining_count: nextStopped ? 0 : Math.max(5, target.remaining_count || 8)
      };
      desc = nextStopped
        ? `Mock HIS 已将 ${target.visit_date} 排班（${target.schedule_id}）在院内设为「停诊」`
        : `Mock HIS 已恢复 ${target.visit_date} 排班（${target.schedule_id}）为「开放有号」`;
    } else if (mode === 'add_slots') {
      patch = {
        source_status: 'available',
        total_count: target.total_count + 5,
        remaining_count: target.remaining_count + 5
      };
      desc = `Mock HIS 已在院内为 ${target.visit_date} 排班临时加号 5 个（当前余号 ${patch.remaining_count}）`;
    }

    await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE).doc(target._id).update({ data: patch });
    return ok({ schedule_id: target.schedule_id, visit_date: target.visit_date, patch }, desc);
  }

  // ==================== HIS：身份核验 ====================
  if (action === 'hisVerifyIdentity') {
    const { hospital_id, patient_name, document_type, document_number_plain, nationality_code } = payload;
    const verified = !(cfg.hisVerifyMode === 'fail');
    await appendFlowLog(db, {
      dir: 'out',
      target: '医院HIS',
      flow: 'F10',
      text: `发起就诊人实名核验（${patient_name || '就诊人'} / ${document_type || ''}）`
    });
    if (cfg.hisVerifyMode === 'fail') {
      await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F11', text: '实名核验未通过（模拟核验失败）' });
      return ok({
        verified: false,
        reason: '医院实名系统未能核对通过，请确认姓名与证件号码准确无误后再试。'
      });
    }
    if (!patient_name || !document_number_plain || String(document_number_plain).trim().length < 5) {
      return ok({
        verified: false,
        reason: '请填写真实姓名和完整的有效证件号码。'
      });
    }
    if (document_type === 'identity_card' && !/^\d{17}[\dXx]$/.test(String(document_number_plain).trim())) {
      return ok({
        verified: false,
        reason: '居民身份证号码应为 18 位数字（末位可为 X），请核对后重新输入。'
      });
    }
    await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F11', text: `实名核验通过（${patient_name}）` });
    return ok({
      verified: true,
      hospital_id: hospital_id || 'HOSP_ZJ_ZY1',
      his_patient_archive_no: genBizNo('HISPAT'),
      nationality_code: nationality_code || 'CHN',
      verified_at: new Date().toISOString()
    });
  }

  // ==================== HIS：查询排班 ====================
  if (action === 'hisQuerySchedules') {
    const query = {};
    if (payload.hospital_id) query.hospital_id = payload.hospital_id;
    if (Array.isArray(payload.hospital_ids) && payload.hospital_ids.length > 0) {
      query.hospital_id = _.in(payload.hospital_ids);
    }
    if (payload.campus_id) query.campus_id = payload.campus_id;
    if (payload.department_id) query.department_id = payload.department_id;
    if (payload.his_doctor_code) query.his_doctor_code = payload.his_doctor_code;
    if (Array.isArray(payload.his_doctor_codes) && payload.his_doctor_codes.length > 0) {
      query.his_doctor_code = _.in(payload.his_doctor_codes);
    }
    if (payload.schedule_id) query.schedule_id = payload.schedule_id;
    if (payload.visit_date) {
      query.visit_date = payload.visit_date;
    } else if (payload.start_date && payload.end_date) {
      query.visit_date = _.gte(payload.start_date).and(_.lte(payload.end_date));
    } else if (payload.start_date) {
      query.visit_date = _.gte(payload.start_date);
    }

    const allSchedules = [];
    const PAGE = 1000;
    for (let skip = 0; skip < 3000; skip += PAGE) {
      const res = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
        .where(query)
        .orderBy('visit_date', 'asc')
        .orderBy('start_time', 'asc')
        .skip(skip)
        .limit(PAGE)
        .get();
      const rows = res.data || [];
      allSchedules.push(...rows);
      if (rows.length < PAGE) break;
    }
    return ok({ schedules: allSchedules, synced_at: new Date().toISOString() });
  }

  // ==================== HIS：锁号 ====================
  if (action === 'hisLockSlot') {
    const { hospital_id, schedule_id, lock_request_no, order_no, lock_minutes = 15 } = payload;
    const existing = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ record_type: 'lock', lock_request_no })
      .limit(1)
      .get();
    if (existing.data && existing.data.length > 0) {
      const rec = existing.data[0];
      return ok({
        status: rec.lock_status === 'locked' ? 'locked' : rec.lock_status,
        his_lock_token: rec.his_lock_token,
        lock_expires_at: rec.lock_expires_at,
        idempotent: true
      });
    }

    if (cfg.hisLockMode === 'fail') {
      await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F13', order_no, text: `锁号明确失败（单号 ${lock_request_no}）` });
      return ok({
        status: 'failed',
        reason: '抱歉，该时段号源刚刚被其他患者抢完，请返回更换其他日期或医生。'
      });
    }

    const schRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
      .where({ hospital_id, schedule_id })
      .limit(1)
      .get();
    if (!schRes.data || schRes.data.length === 0) {
      return ok({ status: 'failed', reason: '未查询到该排班信息，可能已被医院调整，请重新选择。' });
    }
    const sch = schRes.data[0];
    if (sch.source_status !== 'available') {
      const stText = sch.source_status === 'stopped' ? '已停诊' : '暂未开放';
      return ok({ status: 'failed', reason: `抱歉，该时段排班${stText}，请更换其他日期或医生。` });
    }
    if (sch.remaining_count <= 0) {
      return ok({ status: 'failed', reason: '该时段号源已约满，请更换其他日期或医生。' });
    }

    // 确定性 _id 抢占锁记录，杜绝同一 lock_request_no 并发重入重复扣减
    const hisLockToken = genBizNo('HISLOCK');
    const lockExpiresAt = new Date(Date.now() + Number(lock_minutes) * 60 * 1000).toISOString();
    const lockDocId = `LOCK_${lock_request_no}`;
    try {
      await db.collection(COLLECTIONS.MOCK_HIS_REG).add({
        data: {
          _id: lockDocId,
          record_type: 'lock',
          hospital_id,
          schedule_id,
          order_no,
          lock_request_no,
          his_lock_token: hisLockToken,
          lock_status: 'locking_claim',
          lock_expires_at: lockExpiresAt,
          created_at: new Date().toISOString()
        }
      });
    } catch (dupErr) {
      const retryExist = await db.collection(COLLECTIONS.MOCK_HIS_REG).where({ _id: lockDocId }).limit(1).get();
      if (retryExist.data && retryExist.data.length > 0 && retryExist.data[0].lock_status === 'locked') {
        const rec = retryExist.data[0];
        return ok({
          status: 'locked',
          his_lock_token: rec.his_lock_token,
          lock_expires_at: rec.lock_expires_at,
          idempotent: true
        });
      }
      return ok({ status: 'failed', reason: '锁号请求正在处理中，请稍后刷新进度。' });
    }

    // 严格原子 CAS 扣减余号：仅当 source_status==='available' 且 remaining_count > 0 时扣减 1，彻底杜绝并发超卖与负库存
    const decRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
      .where({ _id: sch._id, source_status: 'available', remaining_count: _.gt(0) })
      .update({ data: { remaining_count: _.inc(-1) } });
    if (!decRes.stats || decRes.stats.updated === 0) {
      await db.collection(COLLECTIONS.MOCK_HIS_REG).doc(lockDocId).remove().catch(() => {});
      return ok({ status: 'failed', reason: '抱歉，该时段号源刚刚被其他患者抢完，请更换其他日期或医生。' });
    }

    await db.collection(COLLECTIONS.MOCK_HIS_REG).doc(lockDocId).update({
      data: { lock_status: 'locked' }
    });
    await syncScheduleCopy(db, hospital_id, schedule_id);

    if (cfg.hisLockMode === 'timeout_then_success') {
      await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F13', order_no, text: `锁号响应超时（单号 ${lock_request_no}，需原单号查单）` });
      return ok({
        status: 'unknown',
        reason: '医院锁号响应较慢，系统正在为您核实锁号结果，请稍后点击「查询最新处理进度」。'
      });
    }

    await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F13', order_no, text: `锁号成功（锁号凭据 ${hisLockToken}）` });
    return ok({
      status: 'locked',
      his_lock_token: hisLockToken,
      lock_expires_at: lockExpiresAt
    });
  }

  // ==================== HIS：锁号查单 ====================
  if (action === 'hisQueryLock') {
    const { lock_request_no } = payload;
    const existing = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ record_type: 'lock', lock_request_no })
      .limit(1)
      .get();
    if (!existing.data || existing.data.length === 0) {
      return ok({ status: 'not_found', reason: '医院暂未返回该笔锁号记录，请稍后再查。' });
    }
    const rec = existing.data[0];
    return ok({
      status: rec.lock_status,
      his_lock_token: rec.his_lock_token,
      lock_expires_at: rec.lock_expires_at
    });
  }

  // ==================== HIS：释放锁号 ====================
  if (action === 'hisReleaseSlot') {
    const { lock_request_no, release_request_no } = payload;
    const existing = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ record_type: 'lock', lock_request_no })
      .limit(1)
      .get();
    if (!existing.data || existing.data.length === 0) {
      return ok({ status: 'released', reason: '号源已释放' });
    }
    const rec = existing.data[0];
    if (rec.lock_status === 'released') {
      return ok({ status: 'released', idempotent: true });
    }
    if (rec.lock_status === 'confirmed') {
      return ok({ status: 'already_confirmed', reason: '该号源已确认挂号成功，无需释放。' });
    }

    // 原子 CAS 抢占释放：确保并发多次释放或与确认并发时，绝不会重复 +1 回补号源
    const relClaim = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ _id: rec._id, lock_status: 'locked' })
      .update({
        data: {
          lock_status: 'released',
          release_request_no: release_request_no || genBizNo('REL'),
          released_at: new Date().toISOString()
        }
      });
    if (!relClaim.stats || relClaim.stats.updated === 0) {
      const fresh = await db.collection(COLLECTIONS.MOCK_HIS_REG).doc(rec._id).get();
      const curStatus = fresh.data && fresh.data.lock_status;
      if (curStatus === 'confirmed') {
        return ok({ status: 'already_confirmed', reason: '该号源已确认挂号成功，无需释放。' });
      }
      return ok({ status: 'released', idempotent: true });
    }

    const schRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
      .where({ hospital_id: rec.hospital_id, schedule_id: rec.schedule_id })
      .limit(1)
      .get();
    if (schRes.data && schRes.data.length > 0) {
      const sch = schRes.data[0];
      await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
        .where({ _id: sch._id, remaining_count: _.lt(sch.total_count) })
        .update({ data: { remaining_count: _.inc(1) } });
      await syncScheduleCopy(db, rec.hospital_id, rec.schedule_id);
    }
    return ok({ status: 'released' });
  }

  // ==================== HIS：确认挂号 ====================
  if (action === 'hisConfirmRegistration') {
    const { hospital_id, schedule_id, order_no, confirm_request_no, lock_request_no, his_lock_token } = payload;
    const existReg = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ record_type: 'registration', confirm_request_no })
      .limit(1)
      .get();
    if (existReg.data && existReg.data.length > 0) {
      const r = existReg.data[0];
      return ok({
        status: 'booked',
        his_registration_id: r.his_registration_id,
        sequence_no: r.sequence_no,
        expected_time: r.expected_time,
        pickup_code: r.pickup_code,
        credential_payload: r.credential_payload,
        idempotent: true
      });
    }

    if (cfg.hisConfirmMode === 'fail') {
      await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F13', order_no, text: `挂号确认失败（确认号 ${confirm_request_no}，触发异常退款）` });
      if (lock_request_no) {
        const lRes = await db.collection(COLLECTIONS.MOCK_HIS_REG)
          .where({ record_type: 'lock', lock_request_no })
          .limit(1)
          .get();
        if (lRes.data && lRes.data.length > 0 && lRes.data[0].lock_status === 'locked') {
          const relUpd = await db.collection(COLLECTIONS.MOCK_HIS_REG)
            .where({ _id: lRes.data[0]._id, lock_status: 'locked' })
            .update({ data: { lock_status: 'released', released_at: new Date().toISOString() } });
          if (relUpd.stats && relUpd.stats.updated === 1) {
            const sRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
              .where({ hospital_id, schedule_id })
              .limit(1)
              .get();
            if (sRes.data && sRes.data.length > 0) {
              const sDoc = sRes.data[0];
              await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
                .where({ _id: sDoc._id, remaining_count: _.lt(sDoc.total_count) })
                .update({ data: { remaining_count: _.inc(1) } });
              await syncScheduleCopy(db, hospital_id, schedule_id);
            }
          }
        }
      }
      return ok({
        status: 'failed',
        reason: '很抱歉，医院未能确认本次挂号（医生可能临时停诊或号源变动），如已付款系统已自动为您发起全额原路退款。'
      });
    }

    const schRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
      .where({ hospital_id, schedule_id })
      .limit(1)
      .get();
    if (!schRes.data || schRes.data.length === 0) {
      return ok({ status: 'failed', reason: '未找到对应排班信息，挂号未能确认。' });
    }
    const sch = schRes.data[0];
    let latestRemaining = sch.remaining_count;

    if (his_lock_token && lock_request_no) {
      const lRes = await db.collection(COLLECTIONS.MOCK_HIS_REG)
        .where({ record_type: 'lock', lock_request_no, his_lock_token })
        .limit(1)
        .get();
      if (!lRes.data || lRes.data.length === 0) {
        return ok({ status: 'failed', reason: '您的锁号已过期或失效，未能完成挂号确认。' });
      }
      // 原子 CAS：防止「支付后确认」与「超时释放锁号」并发冲突
      const cfmLock = await db.collection(COLLECTIONS.MOCK_HIS_REG)
        .where({ _id: lRes.data[0]._id, lock_status: 'locked' })
        .update({ data: { lock_status: 'confirmed', confirmed_at: new Date().toISOString() } });
      if (!cfmLock.stats || cfmLock.stats.updated === 0) {
        return ok({ status: 'failed', reason: '您的锁号已过期或已被释放，未能完成挂号确认。' });
      }
    } else {
      if (sch.source_status !== 'available' || sch.remaining_count <= 0) {
        return ok({ status: 'failed', reason: '抱歉，该时段已无剩余号源，请更换其他日期或医生。' });
      }
      // 严格原子 CAS 扣减余号：杜绝免预付医院多用户同时抢最后一个号时超卖
      const decRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
        .where({ _id: sch._id, source_status: 'available', remaining_count: _.gt(0) })
        .update({ data: { remaining_count: _.inc(-1) } });
      if (!decRes.stats || decRes.stats.updated === 0) {
        return ok({ status: 'failed', reason: '抱歉，该时段号源刚刚被其他患者抢完，请更换其他日期或医生。' });
      }
      const synced = await syncScheduleCopy(db, hospital_id, schedule_id);
      if (synced && typeof synced.remaining_count === 'number') {
        latestRemaining = synced.remaining_count;
      }
    }

    // 原子递增序号避免并发分配重复就诊序号
    await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE).doc(sch._id).update({
      data: { issued_seq: _.inc(1) }
    });
    const seqDoc = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE).doc(sch._id).get();
    const issuedSeq = seqDoc.data && seqDoc.data.issued_seq;
    const seqNum = issuedSeq ? Number(issuedSeq) : Math.max(1, sch.total_count - latestRemaining);
    const sequenceNo = `${String(seqNum).padStart(2, '0')}号`;
    const expectedTime = calcExpectedTime(sch.start_time, seqNum);
    const hisRegistrationId = genBizNo('HISREG');
    const pickupCode = String(Math.floor(100000 + Math.random() * 900000));
    const credentialPayload = JSON.stringify({
      his_registration_id: hisRegistrationId,
      order_no,
      hospital_id,
      schedule_id,
      visit_date: sch.visit_date,
      room_name: sch.room_name,
      sequence_no: sequenceNo,
      expected_time: expectedTime,
      pickup_code: pickupCode
    });

    const regDocId = `REG_${confirm_request_no}`;
    try {
      await db.collection(COLLECTIONS.MOCK_HIS_REG).add({
        data: {
          _id: regDocId,
          record_type: 'registration',
          hospital_id,
          schedule_id,
          order_no,
          confirm_request_no,
          his_registration_id: hisRegistrationId,
          sequence_no: sequenceNo,
          expected_time: expectedTime,
          pickup_code: pickupCode,
          credential_payload: credentialPayload,
          visit_status: 'booked',
          created_at: new Date().toISOString()
        }
      });
    } catch (dupErr) {
      const rExist = await db.collection(COLLECTIONS.MOCK_HIS_REG).where({ _id: regDocId }).limit(1).get();
      if (rExist.data && rExist.data.length > 0) {
        const r = rExist.data[0];
        return ok({
          status: 'booked',
          his_registration_id: r.his_registration_id,
          sequence_no: r.sequence_no,
          expected_time: r.expected_time,
          pickup_code: r.pickup_code,
          credential_payload: r.credential_payload,
          idempotent: true
        });
      }
      throw dupErr;
    }

    if (cfg.hisConfirmMode === 'timeout_then_success') {
      await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F13', order_no, text: `挂号确认超时（确认号 ${confirm_request_no}，待查单）` });
      return ok({
        status: 'unknown',
        reason: '医院确认挂号响应稍慢，请勿重复下单，稍后点击「查询最新处理进度」获取电子凭证。'
      });
    }

    await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F13', order_no, text: `挂号确认成功（HIS号 ${hisRegistrationId} · ${sequenceNo}）` });
    return ok({
      status: 'booked',
      his_registration_id: hisRegistrationId,
      sequence_no: sequenceNo,
      expected_time: expectedTime,
      pickup_code: pickupCode,
      credential_payload: credentialPayload
    });
  }

  // ==================== HIS：挂号查单 ====================
  if (action === 'hisQueryRegistration') {
    const { confirm_request_no, his_registration_id } = payload;
    const q = { record_type: 'registration' };
    if (confirm_request_no) q.confirm_request_no = confirm_request_no;
    else if (his_registration_id) q.his_registration_id = his_registration_id;
    const existReg = await db.collection(COLLECTIONS.MOCK_HIS_REG).where(q).limit(1).get();
    if (!existReg.data || existReg.data.length === 0) {
      return ok({ status: 'not_found', reason: '医院暂未返回挂号确认记录，请稍后再查。' });
    }
    const r = existReg.data[0];
    return ok({
      status: r.visit_status,
      his_registration_id: r.his_registration_id,
      sequence_no: r.sequence_no,
      expected_time: r.expected_time,
      pickup_code: r.pickup_code,
      credential_payload: r.credential_payload
    });
  }

  // ==================== HIS：退号 ====================
  if (action === 'hisCancelRegistration') {
    const { hospital_id, his_registration_id, cancel_request_no, cancel_reason } = payload;
    const byReq = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ record_type: 'registration', cancel_request_no })
      .limit(1)
      .get();
    if (byReq.data && byReq.data.length > 0 && byReq.data[0].visit_status === 'cancelled') {
      return ok({ status: 'cancelled', cancelled_at: byReq.data[0].cancelled_at, idempotent: true });
    }

    const regRes = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ record_type: 'registration', hospital_id, his_registration_id })
      .limit(1)
      .get();
    if (!regRes.data || regRes.data.length === 0) {
      return ok({ status: 'rejected', reason: '医院未查到对应的有效挂号记录，暂无法退号。' });
    }
    const reg = regRes.data[0];

    if (reg.visit_status === 'cancelled') {
      return ok({ status: 'cancelled', cancelled_at: reg.cancelled_at || new Date().toISOString(), idempotent: true });
    }
    if (['checked_in', 'in_consultation', 'completed'].includes(reg.visit_status)) {
      return ok({ status: 'rejected', reason: '您已到院报到或完成就诊，无法再在线上取消预约。' });
    }
    if (cfg.hisCancelMode === 'reject') {
      await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F29', text: `退号被明确拒绝（退号业务号 ${cancel_request_no}）` });
      return ok({ status: 'rejected', reason: '医院退号未通过：该号可能已取纸质号或超过院内退号时限，您的原预约仍然有效。' });
    }

    // 原子 CAS 退号：只有从 booked -> cancelled 成功的那唯一请求才能回补号源，杜绝并发退号重复 +1
    const cancelledAt = new Date().toISOString();
    const cancelClaim = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ _id: reg._id, visit_status: 'booked' })
      .update({
        data: {
          visit_status: 'cancelled',
          cancel_request_no,
          cancel_reason: cancel_reason || '',
          cancelled_at: cancelledAt
        }
      });
    if (!cancelClaim.stats || cancelClaim.stats.updated === 0) {
      const freshReg = await db.collection(COLLECTIONS.MOCK_HIS_REG).doc(reg._id).get();
      const fr = freshReg.data || {};
      if (fr.visit_status === 'cancelled') {
        return ok({ status: 'cancelled', cancelled_at: fr.cancelled_at || cancelledAt, idempotent: true });
      }
      return ok({ status: 'rejected', reason: '您已到院报到或就诊状态已更新，无法在线上取消预约。' });
    }

    const schRes = await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
      .where({ hospital_id: reg.hospital_id, schedule_id: reg.schedule_id })
      .limit(1)
      .get();
    if (schRes.data && schRes.data.length > 0) {
      const sch = schRes.data[0];
      await db.collection(COLLECTIONS.MOCK_HIS_SCHEDULE)
        .where({ _id: sch._id, remaining_count: _.lt(sch.total_count) })
        .update({ data: { remaining_count: _.inc(1) } });
      await syncScheduleCopy(db, reg.hospital_id, reg.schedule_id);
    }

    if (cfg.hisCancelMode === 'timeout_then_success') {
      await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F29', text: `退号响应超时（沿用 ${cancel_request_no} 查单）` });
      return ok({
        status: 'unknown',
        reason: '医院退号系统响应较慢，订单暂保持「退号处理中」，请稍后点击「查询最新处理进度」。'
      });
    }

    await appendFlowLog(db, { dir: 'in', target: '医院HIS', flow: 'F29', text: `退号确认成功并回补号源（${cancel_request_no}）` });
    return ok({ status: 'cancelled', cancelled_at: cancelledAt });
  }

  // ==================== HIS：退号查单 ====================
  if (action === 'hisQueryCancel') {
    const { cancel_request_no, his_registration_id } = payload;
    const q = { record_type: 'registration' };
    if (cancel_request_no) q.cancel_request_no = cancel_request_no;
    else if (his_registration_id) q.his_registration_id = his_registration_id;
    const res = await db.collection(COLLECTIONS.MOCK_HIS_REG).where(q).limit(1).get();
    if (!res.data || res.data.length === 0) {
      return ok({ status: 'not_found', reason: '医院暂未返回退号进度，请稍后再查。' });
    }
    const r = res.data[0];
    if (r.visit_status === 'cancelled') {
      return ok({ status: 'cancelled', cancelled_at: r.cancelled_at });
    }
    return ok({ status: r.visit_status, reason: '医院仍在处理退号中，请稍后再查。' });
  }

  // ==================== HIS：更新就诊状态 ====================
  if (action === 'hisUpdateVisitStatus') {
    const { his_registration_id, visit_status } = payload;
    const allowed = ['checked_in', 'in_consultation', 'completed', 'no_show'];
    if (!allowed.includes(visit_status)) {
      return fail('不支持的就诊状态');
    }
    const res = await db.collection(COLLECTIONS.MOCK_HIS_REG)
      .where({ record_type: 'registration', his_registration_id })
      .limit(1)
      .get();
    if (res.data && res.data.length > 0) {
      await db.collection(COLLECTIONS.MOCK_HIS_REG).doc(res.data[0]._id).update({
        data: { visit_status, updated_at: new Date().toISOString() }
      });
    }
    return ok({ his_registration_id, visit_status });
  }

  // ==================== 支付平台：创建支付单 ====================
  if (action === 'payCreateOrder') {
    const { payment_request_no, order_no, amount, currency = 'CNY', payment_deadline_at } = payload;
    const exist = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
      .where({ txn_type: 'pay', payment_request_no })
      .limit(1)
      .get();
    if (exist.data && exist.data.length > 0) {
      return ok({
        payment_request_no,
        provider_payment_no: exist.data[0].provider_payment_no,
        pay_params: {
          prepay_id: exist.data[0].prepay_id,
          amount: exist.data[0].amount,
          currency: exist.data[0].currency,
          payment_deadline_at
        },
        idempotent: true
      });
    }
    const prepayId = genBizNo('PREPAY');
    await db.collection(COLLECTIONS.MOCK_PAY_TXN).add({
      data: {
        txn_type: 'pay',
        payment_provider: 'wechat_pay',
        payment_request_no,
        order_no,
        prepay_id: prepayId,
        provider_payment_no: null,
        amount: roundMoney(amount),
        paid_amount: null,
        currency,
        payment_method: null,
        status: 'pending',
        created_at: new Date().toISOString(),
        paid_at: null
      }
    });
    await appendFlowLog(db, { dir: 'out', target: '支付平台', flow: 'F21', order_no, text: `创建支付单 ${payment_request_no}（¥${roundMoney(amount)}）` });
    return ok({
      payment_request_no,
      pay_params: {
        prepay_id: prepayId,
        amount: roundMoney(amount),
        currency,
        payment_deadline_at
      }
    });
  }

  // ==================== 支付平台：完成支付并签发回调 ====================
  if (action === 'paySimulatePay') {
    const { payment_request_no, payment_method = 'balance' } = payload;
    const exist = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
      .where({ txn_type: 'pay', payment_request_no })
      .limit(1)
      .get();
    if (!exist.data || exist.data.length === 0) {
      return fail('未找到待支付订单，请返回刷新后重试。');
    }
    const txn = exist.data[0];
    if (txn.status === 'closed') {
      return fail('该支付单已超时关闭，请重新选择号源预约。');
    }

    let providerPaymentNo = txn.provider_payment_no || genBizNo('WXPAY');
    let paidAt = txn.paid_at || new Date().toISOString();
    if (txn.status !== 'paid') {
      // 原子 CAS：防止「支付」与「超时关单」并发覆盖
      const payClaim = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
        .where({ _id: txn._id, status: _.in(['pending', 'unknown']) })
        .update({
          data: {
            status: 'paid',
            provider_payment_no: providerPaymentNo,
            paid_amount: txn.amount,
            payment_method,
            paid_at: paidAt
          }
        });
      if (!payClaim.stats || payClaim.stats.updated === 0) {
        const freshTxn = (await db.collection(COLLECTIONS.MOCK_PAY_TXN).doc(txn._id).get()).data || {};
        if (freshTxn.status === 'closed') {
          return fail('该支付单已超时关闭，请重新选择号源预约。');
        }
        if (freshTxn.status === 'paid') {
          providerPaymentNo = freshTxn.provider_payment_no || providerPaymentNo;
          paidAt = freshTxn.paid_at || paidAt;
        }
      }
    }

    if (cfg.payMode === 'unknown') {
      return ok({
        delivery_mode: 'unknown',
        reason: '支付结果通知稍有延迟，请勿重复支付，稍后点击「刷新支付结果」核对。'
      });
    }

    const callbackBody = {
      payment_provider: txn.payment_provider,
      payment_request_no: txn.payment_request_no,
      order_no: txn.order_no,
      provider_payment_no: providerPaymentNo,
      paid_amount: txn.amount,
      currency: txn.currency,
      payment_method,
      payment_result: 'paid',
      platform_time: paidAt
    };
    let signature = signPayload(callbackBody);
    if (cfg.payMode === 'tampered_sig') {
      signature = '0000000000000000000000000000000000000000000000000000000000000000';
    }

    await appendFlowLog(db, {
      dir: 'in',
      target: '支付平台',
      flow: 'F22',
      order_no: txn.order_no,
      text: cfg.payMode === 'tampered_sig'
        ? `收到支付回调 ${txn.payment_request_no}（签名被篡改，待验签拦截）`
        : `收到已签名支付回调 ${txn.payment_request_no}（实付 ¥${txn.amount}）`
    });
    return ok({
      delivery_mode: 'callback',
      callback: { ...callbackBody, signature }
    });
  }

  // ==================== 支付平台：主动查单 ====================
  if (action === 'payQueryOrder') {
    const { payment_request_no, is_deadline_check = false } = payload;
    const exist = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
      .where({ txn_type: 'pay', payment_request_no })
      .limit(1)
      .get();
    if (!exist.data || exist.data.length === 0) {
      return ok({ status: 'not_found' });
    }
    let txn = exist.data[0];

    if (is_deadline_check && txn.status === 'pending' && cfg.payMode === 'timeout_paid') {
      const providerPaymentNo = genBizNo('WXPAY');
      const paidAt = new Date().toISOString();
      await db.collection(COLLECTIONS.MOCK_PAY_TXN).doc(txn._id).update({
        data: {
          status: 'paid',
          provider_payment_no: providerPaymentNo,
          paid_amount: txn.amount,
          payment_method: 'balance',
          paid_at: paidAt
        }
      });
      txn = { ...txn, status: 'paid', provider_payment_no: providerPaymentNo, paid_amount: txn.amount, payment_method: 'balance', paid_at: paidAt };
    }

    if (is_deadline_check && cfg.payMode === 'timeout_still_unknown') {
      return ok({
        status: 'unknown',
        reason: '银行清算结果仍在核对中，系统将持续为您跟进，请稍后再查看。'
      });
    }

    const body = {
      payment_provider: txn.payment_provider,
      payment_request_no: txn.payment_request_no,
      order_no: txn.order_no,
      provider_payment_no: txn.provider_payment_no || '',
      paid_amount: txn.paid_amount || 0,
      currency: txn.currency,
      payment_method: txn.payment_method || '',
      payment_result: txn.status,
      platform_time: txn.paid_at || new Date().toISOString()
    };
    return ok({
      status: txn.status,
      callback: { ...body, signature: signPayload(body) }
    });
  }

  // ==================== 支付平台：关单 ====================
  if (action === 'payCloseOrder') {
    const { payment_request_no } = payload;
    const exist = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
      .where({ txn_type: 'pay', payment_request_no })
      .limit(1)
      .get();
    if (!exist.data || exist.data.length === 0) {
      return ok({ status: 'closed' });
    }
    const txn = exist.data[0];
    if (txn.status === 'paid') {
      return ok({ status: 'already_paid', reason: '系统检测到您刚刚完成付款，已为您保留订单。' });
    }
    // 原子 CAS 关单：若支付刚抢先落库，关单不会覆盖已支付记录
    const closeClaim = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
      .where({ _id: txn._id, status: _.in(['pending', 'unknown']) })
      .update({
        data: { status: 'closed', closed_at: new Date().toISOString() }
      });
    if (!closeClaim.stats || closeClaim.stats.updated === 0) {
      const freshTxn = (await db.collection(COLLECTIONS.MOCK_PAY_TXN).doc(txn._id).get()).data || {};
      if (freshTxn.status === 'paid') {
        return ok({ status: 'already_paid', reason: '系统检测到您刚刚完成付款，已为您保留订单。' });
      }
    }
    return ok({ status: 'closed' });
  }

  // ==================== 支付平台：申请/重试退款 ====================
  if (action === 'refundApply') {
    const { refund_request_no, payment_request_no, provider_payment_no, amount, currency = 'CNY', refund_reason } = payload;
    const exist = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
      .where({ txn_type: 'refund', refund_request_no })
      .limit(1)
      .get();

    let attemptCount = 1;
    let existingDoc = null;
    if (exist.data && exist.data.length > 0) {
      existingDoc = exist.data[0];
      if (existingDoc.status === 'succeeded') {
        const body = {
          refund_request_no: existingDoc.refund_request_no,
          payment_request_no: existingDoc.payment_request_no,
          provider_refund_no: existingDoc.provider_refund_no,
          amount: existingDoc.amount,
          currency: existingDoc.currency,
          refund_result: 'succeeded',
          platform_time: existingDoc.completed_at
        };
        return ok({
          status: 'succeeded',
          callback: { ...body, signature: signPayload(body) },
          idempotent: true
        });
      }
      attemptCount = (existingDoc.attempt_count || 1) + 1;
    }

    if (cfg.refundMode === 'exception' || (cfg.refundMode === 'exception_then_retry_ok' && attemptCount === 1)) {
      const nowIso = new Date().toISOString();
      if (existingDoc) {
        await db.collection(COLLECTIONS.MOCK_PAY_TXN).doc(existingDoc._id).update({
          data: { status: 'exception', attempt_count: attemptCount, updated_at: nowIso }
        });
      } else {
        await db.collection(COLLECTIONS.MOCK_PAY_TXN).add({
          data: {
            txn_type: 'refund',
            refund_request_no,
            payment_request_no,
            provider_payment_no,
            provider_refund_no: null,
            amount: roundMoney(amount),
            currency,
            refund_reason,
            status: 'exception',
            attempt_count: attemptCount,
            created_at: nowIso,
            updated_at: nowIso
          }
        });
      }
      await appendFlowLog(db, { dir: 'in', target: '支付平台', flow: 'F35', text: `退款异常（单号 ${refund_request_no} · 第${attemptCount}次）` });
      return ok({
        status: 'exception',
        reason: '退款通道暂时繁忙，本次退款未能即时完成，请稍后在订单详情中点击「重试退款」，系统将沿用原退款单安全重试。'
      });
    }

    const providerRefundNo = (existingDoc && existingDoc.provider_refund_no) || genBizNo('WXREF');
    const completedAt = new Date().toISOString();
    if (existingDoc) {
      await db.collection(COLLECTIONS.MOCK_PAY_TXN).doc(existingDoc._id).update({
        data: {
          provider_refund_no: providerRefundNo,
          status: 'succeeded',
          attempt_count: attemptCount,
          completed_at: completedAt,
          updated_at: completedAt
        }
      });
    } else {
      await db.collection(COLLECTIONS.MOCK_PAY_TXN).add({
        data: {
          txn_type: 'refund',
          refund_request_no,
          payment_request_no,
          provider_payment_no,
          provider_refund_no: providerRefundNo,
          amount: roundMoney(amount),
          currency,
          refund_reason,
          status: 'succeeded',
          attempt_count: attemptCount,
          created_at: completedAt,
          completed_at: completedAt,
          updated_at: completedAt
        }
      });
    }

    if (cfg.refundMode === 'timeout_then_success') {
      return ok({
        status: 'processing',
        reason: '退款申请已受理，银行正在原路退回中，请稍后点击查询最新到账进度。'
      });
    }

    const body = {
      refund_request_no,
      payment_request_no,
      provider_refund_no: providerRefundNo,
      amount: roundMoney(amount),
      currency,
      refund_result: 'succeeded',
      platform_time: completedAt
    };
    await appendFlowLog(db, { dir: 'in', target: '支付平台', flow: 'F35', text: `退款回调验签通过到账（单号 ${refund_request_no} · ¥${roundMoney(amount)}）` });
    return ok({
      status: 'succeeded',
      callback: { ...body, signature: signPayload(body) }
    });
  }

  // ==================== 支付平台：退款查单 ====================
  if (action === 'refundQuery') {
    const { refund_request_no } = payload;
    const exist = await db.collection(COLLECTIONS.MOCK_PAY_TXN)
      .where({ txn_type: 'refund', refund_request_no })
      .limit(1)
      .get();
    if (!exist.data || exist.data.length === 0) {
      return ok({ status: 'not_found' });
    }
    const r = exist.data[0];
    const body = {
      refund_request_no: r.refund_request_no,
      payment_request_no: r.payment_request_no,
      provider_refund_no: r.provider_refund_no || '',
      amount: r.amount,
      currency: r.currency,
      refund_result: r.status,
      platform_time: r.completed_at || r.updated_at || r.created_at
    };
    return ok({
      status: r.status,
      callback: { ...body, signature: signPayload(body) }
    });
  }

  return fail('暂不支持该操作，请稍后再试。');
}

module.exports = {
  invokeGateway,
  getDebugConfig,
  setDebugConfig,
  appendFlowLog
};
