const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const { invokeGateway } = require('./gatewayCore');
const { syncCatalogFromHis, syncSchedulesChunkFromHis, syncPlatformFromHis } = require('./hisSyncCore');
const { COLLECTIONS, formatDate, ok, fail } = require('./common');

async function ensureCollections() {
  const created = [];
  const existing = [];
  const failed = [];
  await Promise.all(Object.values(COLLECTIONS).map(async (colName) => {
    try {
      await db.createCollection(colName);
      created.push(colName);
    } catch (e) {
      const msg = String((e && e.message) || e || '');
      if (msg.includes('already exists') || msg.includes('Table exist') || msg.includes('Exist')) {
        existing.push(colName);
      } else {
        failed.push({ colName, error: msg });
      }
    }
  }));
  if (failed.length > 0) {
    throw new Error('创建云数据库集合失败: ' + JSON.stringify(failed));
  }
  return { created, existing };
}

exports.main = async (event) => {
  try {
    const action = (event && event.action) || 'initAll';
    const payload = (event && event.payload) || {};
    const forceReset = Boolean((event && event.forceReset) || payload.forceReset);

    // 1. 快速就绪检查（首页启动调用，已有数据时 ~120ms 返回）
    if (action === 'initAll') {
      const colInfo = await ensureCollections();

      if (!forceReset) {
        const today = formatDate(new Date());
        const [hisCat, platHosp, platSch] = await Promise.all([
          db.collection(COLLECTIONS.MOCK_HIS_CATALOG).limit(1).get(),
          db.collection(COLLECTIONS.HOSPITAL).limit(1).get(),
          db.collection(COLLECTIONS.SCHEDULE).where({ visit_date: db.command.gte(today) }).limit(1).get()
        ]);
        if (
          hisCat.data && hisCat.data.length > 0 &&
          platHosp.data && platHosp.data.length > 0 &&
          platSch.data && platSch.data.length > 0
        ) {
          return ok({ alreadyInitialized: true, collections: colInfo }, '系统数据已就绪');
        }
      }

      await invokeGateway(db, 'hisBootstrapHospitals', { forceReset });
      const syncResult = await syncPlatformFromHis(db, { forceResetCopies: forceReset });
      return ok({
        alreadyInitialized: false,
        collections: colInfo,
        ...syncResult
      }, '已完成院端初始化与平台副本同步');
    }

    // 2. 分片初始化阶段 A：创建集合 + 写入院端目录 + 同步平台目录副本，返回排班分片清单
    if (action === 'initCatalog') {
      const colInfo = await ensureCollections();
      await invokeGateway(db, 'hisBootstrapCatalogOnly', { forceReset: true });
      const catSync = await syncCatalogFromHis(db, { clearSchedules: true });
      const ids = catSync.hospital_ids || [];
      const chunks = [];
      for (let i = 0; i < ids.length; i += 3) {
        chunks.push(ids.slice(i, i + 3));
      }
      return ok({
        collections: colInfo,
        counts: catSync.counts,
        chunks
      }, '已完成医院、科室与医生主数据同步');
    }

    // 3. 分片初始化阶段 B：写入指定 3 家医院的院端排班并同步至平台副本（单次 < 0.7s）
    if (action === 'syncScheduleChunk') {
      const hospitalIds = Array.isArray(payload.hospital_ids) ? payload.hospital_ids : [];
      if (hospitalIds.length === 0) return fail('缺少医院分片参数');
      await invokeGateway(db, 'hisBootstrapSchedulesChunk', { hospital_ids: hospitalIds });
      const syncRes = await syncSchedulesChunkFromHis(db, { hospital_ids: hospitalIds });
      return ok(syncRes, '分片排班同步完成');
    }

    // 4. 仅从院端同步排班分片（不重写院端数据，供调试台「同步副本」使用）
    if (action === 'syncPlatformCatalogOnly') {
      const catSync = await syncCatalogFromHis(db, { clearSchedules: true });
      const ids = catSync.hospital_ids || [];
      const chunks = [];
      for (let i = 0; i < ids.length; i += 3) {
        chunks.push(ids.slice(i, i + 3));
      }
      return ok({ counts: catSync.counts, chunks }, '目录副本已同步');
    }

    if (action === 'syncPlatformScheduleChunk') {
      const hospitalIds = Array.isArray(payload.hospital_ids) ? payload.hospital_ids : [];
      if (hospitalIds.length === 0) return fail('缺少医院分片参数');
      const syncRes = await syncSchedulesChunkFromHis(db, { hospital_ids: hospitalIds });
      return ok(syncRes, '排班副本分片已同步');
    }

    return fail('暂不支持该初始化操作。');
  } catch (err) {
    console.error('seedInit error:', err);
    return fail('系统数据初始化遇到一点问题，请稍后重试。', 500);
  }
};
