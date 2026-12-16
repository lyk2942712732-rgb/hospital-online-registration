const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const { invokeGateway } = require('./gatewayCore');
const {
  COLLECTIONS,
  isAdminAccount,
  encryptText,
  decryptText,
  maskDocumentNumber,
  maskMobile,
  genBigIntId,
  ok,
  fail
} = require('./common');

// 确保当前微信 OPENID 对应的 user_account + user_auth 已建立
async function ensureAccount(openid) {
  const nowIso = new Date().toISOString();
  const authRes = await db.collection(COLLECTIONS.USER_AUTH)
    .where({
      auth_provider: 'wechat',
      auth_type: 'oauth',
      auth_identifier: openid
    })
    .limit(1)
    .get();

  if (authRes.data && authRes.data.length > 0) {
    const auth = authRes.data[0];
    if (auth.auth_status !== 'active') {
      throw new Error('当前登录认证方式已停用，禁止登录');
    }
    const accRes = await db.collection(COLLECTIONS.USER_ACCOUNT)
      .where({ user_id: auth.user_id })
      .limit(1)
      .get();
    if (!accRes.data || accRes.data.length === 0) {
      throw new Error('用户账户记录不存在');
    }
    const acc = accRes.data[0];
    if (acc.account_status !== 'active') {
      throw new Error('当前账户已停用，请联系客服');
    }
    await db.collection(COLLECTIONS.USER_ACCOUNT).doc(acc._id).update({
      data: { last_login_at: nowIso, updated_at: nowIso }
    });
    await db.collection(COLLECTIONS.USER_AUTH).doc(auth._id).update({
      data: { last_used_at: nowIso }
    });
    return { account: { ...acc, last_login_at: nowIso }, auth };
  }

  // 首次登录：先落 USER_ACCOUNT，再用确定性 _id 抢占 USER_AUTH；并发冲突时自动清理冗余账户并读取赢家账户
  const userId = genBigIntId();
  const authId = genBigIntId();
  const accDocId = `ACC_${userId}`;
  const accountDoc = {
    _id: accDocId,
    user_id: userId,
    password_hash: null,
    mobile: null,
    created_at: nowIso,
    email: null,
    preferred_language: 'zh-CN',
    account_status: 'active',
    updated_at: nowIso,
    last_login_at: nowIso
  };
  await db.collection(COLLECTIONS.USER_ACCOUNT).add({ data: accountDoc });
  const authDocId = `AUTH_wechat_${openid}`;
  const authDoc = {
    _id: authDocId,
    auth_id: authId,
    user_id: userId,
    auth_type: 'oauth',
    auth_provider: 'wechat',
    auth_identifier: openid,
    auth_status: 'active',
    bound_at: nowIso,
    last_used_at: nowIso
  };
  try {
    await db.collection(COLLECTIONS.USER_AUTH).add({ data: authDoc });
    return { account: accountDoc, auth: authDoc };
  } catch (dupErr) {
    await db.collection(COLLECTIONS.USER_ACCOUNT).doc(accDocId).remove().catch(() => {});
    const againAuth = await db.collection(COLLECTIONS.USER_AUTH)
      .where({ auth_provider: 'wechat', auth_type: 'oauth', auth_identifier: openid })
      .limit(1)
      .get();
    if (againAuth.data && againAuth.data.length > 0) {
      const a0 = againAuth.data[0];
      const againAcc = await db.collection(COLLECTIONS.USER_ACCOUNT)
        .where({ user_id: a0.user_id })
        .limit(1)
        .get();
      if (againAcc.data && againAcc.data.length > 0) {
        return { account: againAcc.data[0], auth: a0 };
      }
    }
    throw dupErr;
  }
}

function presentPatient(p, binding) {
  const plainDoc = decryptText(p.document_number);
  return {
    patient_id: p.patient_id,
    patient_name: p.patient_name,
    nationality_code: p.nationality_code,
    sex: p.sex,
    birth_date: p.birth_date,
    document_type: p.document_type,
    document_number_masked: maskDocumentNumber(plainDoc),
    contact_mobile: p.contact_mobile,
    contact_mobile_masked: maskMobile(p.contact_mobile),
    real_name_status: p.real_name_status,
    verified_at: p.verified_at,
    verification_hospital_id: p.verification_hospital_id,
    relationship_type: binding ? binding.relationship_type : null,
    default_flag: binding ? binding.default_flag : false,
    binding_status: binding ? binding.binding_status : null,
    bound_at: binding ? binding.bound_at : null
  };
}

exports.main = async (event) => {
  try {
    const wxContext = cloud.getWXContext();
    const openid = wxContext.OPENID || (event && event._testOpenid) || 'demo_openid_001';
    const { action, payload = {} } = event || {};

    const { account, auth } = await ensureAccount(openid);

    // 1. 登录与获取当前账户信息
    if (action === 'login' || action === 'getProfile') {
      const bindRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id, binding_status: 'active' })
        .get();
      const violRes = await db.collection(COLLECTIONS.PATIENT_VIOLATION)
        .where({ user_id: account.user_id, violation_subject: 'account', violation_status: 'confirmed' })
        .get();
      const nowIso = new Date().toISOString();
      const activeAccountBlacklist = (violRes.data || []).find(v =>
        v.is_blacklisted && !v.released_at && v.blacklist_start_at <= nowIso && v.blacklist_end_at >= nowIso
      );
      const isAdmin = isAdminAccount(account);
      if (isAdmin && account.account_role !== 'admin') {
        await db.collection(COLLECTIONS.USER_ACCOUNT)
          .where({ user_id: account.user_id })
          .update({ data: { account_role: 'admin', updated_at: nowIso } })
          .catch(() => {});
      }
      return ok({
        account: {
          user_id: account.user_id,
          mobile: account.mobile,
          mobile_masked: account.mobile ? maskMobile(account.mobile) : null,
          email: account.email,
          preferred_language: account.preferred_language,
          account_status: account.account_status,
          account_role: isAdmin ? 'admin' : 'user',
          last_login_at: account.last_login_at
        },
        is_admin: isAdmin,
        auth: {
          auth_type: auth.auth_type,
          auth_provider: auth.auth_provider,
          auth_status: auth.auth_status
        },
        active_patient_count: (bindRes.data || []).length,
        account_blacklist: activeAccountBlacklist || null
      });
    }

    // 2. 更新账户联系方式/语言偏好
    if (action === 'updateAccount') {
      const { mobile, email, preferred_language } = payload;
      const nowIso = new Date().toISOString();
      const updateData = { updated_at: nowIso };

      if (mobile !== undefined && mobile !== null && String(mobile).trim() !== '') {
        const cleanMob = String(mobile).trim();
        const dup = await db.collection(COLLECTIONS.USER_ACCOUNT)
          .where({ mobile: cleanMob, user_id: _.neq(account.user_id) })
          .limit(1)
          .get();
        if (dup.data && dup.data.length > 0) {
          return fail('该手机号已被其他账户绑定');
        }
        updateData.mobile = cleanMob;
      }
      if (email !== undefined && email !== null && String(email).trim() !== '') {
        const cleanEmail = String(email).trim().toLowerCase();
        const dup = await db.collection(COLLECTIONS.USER_ACCOUNT)
          .where({ email: cleanEmail, user_id: _.neq(account.user_id) })
          .limit(1)
          .get();
        if (dup.data && dup.data.length > 0) {
          return fail('该邮箱已被其他账户绑定');
        }
        updateData.email = cleanEmail;
      }
      if (preferred_language) {
        updateData.preferred_language = preferred_language;
      }

      const accRes = await db.collection(COLLECTIONS.USER_ACCOUNT).where({ user_id: account.user_id }).limit(1).get();
      await db.collection(COLLECTIONS.USER_ACCOUNT).doc(accRes.data[0]._id).update({ data: updateData });
      return ok({ ...account, ...updateData }, '账户资料更新成功');
    }

    // 3. 查询当前账户已绑定的就诊人列表（含违约/黑名单摘要）
    if (action === 'listPatients') {
      const includeRevoked = Boolean(payload.includeRevoked);
      const q = { user_id: account.user_id };
      if (!includeRevoked) q.binding_status = _.in(['active', 'pending']);

      const bindRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where(q)
        .orderBy('bound_at', 'desc')
        .get();
      const bindings = bindRes.data || [];
      if (bindings.length === 0) return ok({ list: [] });

      const patientIds = bindings.map(b => b.patient_id);
      const patRes = await db.collection(COLLECTIONS.PATIENT)
        .where({ patient_id: _.in(patientIds) })
        .get();
      const patMap = {};
      (patRes.data || []).forEach(p => { patMap[p.patient_id] = p; });

      // 查询各就诊人的有效违约及黑名单
      const violRes = await db.collection(COLLECTIONS.PATIENT_VIOLATION)
        .where({ patient_id: _.in(patientIds), violation_subject: 'patient', violation_status: 'confirmed' })
        .get();
      const nowIso = new Date().toISOString();
      const violByPat = {};
      (violRes.data || []).forEach(v => {
        if (!violByPat[v.patient_id]) violByPat[v.patient_id] = [];
        violByPat[v.patient_id].push(v);
      });

      const list = bindings
        .filter(b => patMap[b.patient_id])
        .map(b => {
          const base = presentPatient(patMap[b.patient_id], b);
          const vList = violByPat[b.patient_id] || [];
          const noShowCount = vList.filter(v => v.violation_type === 'no_show').length;
          const activeBlacklist = vList.find(v =>
            v.is_blacklisted && !v.released_at && v.blacklist_start_at <= nowIso && v.blacklist_end_at >= nowIso
          );
          return {
            ...base,
            no_show_count: noShowCount,
            is_currently_blacklisted: Boolean(activeBlacklist),
            blacklist_info: activeBlacklist ? {
              blacklist_scope: activeBlacklist.blacklist_scope,
              hospital_id: activeBlacklist.hospital_id,
              blacklist_reason: activeBlacklist.blacklist_reason,
              blacklist_end_at: activeBlacklist.blacklist_end_at
            } : null
          };
        })
        .sort((a, b) => (b.default_flag ? 1 : 0) - (a.default_flag ? 1 : 0));

      return ok({ list });
    }

    // 4. 添加就诊人并调用目标医院 HIS 实名核验
    if (action === 'addPatient') {
      const {
        patient_name,
        nationality_code = 'CHN',
        sex = 'unknown',
        birth_date,
        document_type = 'identity_card',
        document_number,
        contact_mobile,
        relationship_type = 'self',
        default_flag = false,
        hospital_id = 'HOSP_ZJ_ZY1',
        guardian_authorized = true
      } = payload;

      if (!patient_name || !document_number || !contact_mobile || !birth_date) {
        return fail('请完整填写姓名、出生日期、证件号码与联系电话');
      }
      if (relationship_type !== 'self' && !guardian_authorized) {
        return fail('添加亲友就诊人须经本人或合法监护人授权');
      }

      const allowedDocTypes = [
        'identity_card', 'passport', 'foreign_permanent_residence',
        'hmt_residence_permit', 'hk_macao_travel_permit',
        'taiwan_travel_permit', 'birth_certificate', 'other'
      ];
      if (!allowedDocTypes.includes(document_type)) {
        return fail('不支持的证件类型');
      }

      // 校验同一账户有效绑定中最多一位“本人(self)”
      if (relationship_type === 'self') {
        const selfRes = await db.collection(COLLECTIONS.USER_PATIENT)
          .where({ user_id: account.user_id, relationship_type: 'self', binding_status: 'active' })
          .limit(1)
          .get();
        if (selfRes.data && selfRes.data.length > 0) {
          return fail('当前账户已绑定“本人”就诊人，每个账户最多绑定一位本人');
        }
      }

      // 调用外部网关进行受控实名核验
      const hisRes = await invokeGateway(db, 'hisVerifyIdentity', {
        hospital_id,
        patient_name: String(patient_name).trim(),
        document_type,
        document_number_plain: String(document_number).trim(),
        nationality_code
      });
      const verifyData = hisRes && hisRes.data;
      if (!hisRes || hisRes.code !== 0 || !verifyData || !verifyData.verified) {
        return fail((verifyData && verifyData.reason) || '实名信息核验未通过，请核对姓名和证件号后再试。');
      }

      const nowIso = new Date().toISOString();
      const plainDocTrimmed = String(document_number).trim().toUpperCase();

      // 检查是否已有同证件档案（由于密文随机IV，这里对同一用户或全库按受控核验逻辑查重，小规模演示直接解密比对）
      const allPatRes = await db.collection(COLLECTIONS.PATIENT)
        .where({ document_type })
        .limit(200)
        .get();
      let existingPatient = null;
      for (const p of (allPatRes.data || [])) {
        if (decryptText(p.document_number).toUpperCase() === plainDocTrimmed) {
          existingPatient = p;
          break;
        }
      }

      let patientDoc;
      if (existingPatient) {
        // 复用既有患者档案并更新最近核验信息
        const patch = {
          patient_name: String(patient_name).trim(),
          contact_mobile: String(contact_mobile).trim(),
          real_name_status: 'verified',
          verified_at: verifyData.verified_at || nowIso,
          verification_hospital_id: hospital_id
        };
        await db.collection(COLLECTIONS.PATIENT).doc(existingPatient._id).update({ data: patch });
        patientDoc = { ...existingPatient, ...patch };
      } else {
        patientDoc = {
          patient_id: genBigIntId(),
          patient_name: String(patient_name).trim(),
          nationality_code: String(nationality_code).toUpperCase().slice(0, 3),
          sex,
          birth_date,
          document_type,
          document_number: encryptText(plainDocTrimmed),
          contact_mobile: String(contact_mobile).trim(),
          real_name_status: 'verified',
          verified_at: verifyData.verified_at || nowIso,
          verification_hospital_id: hospital_id
        };
        await db.collection(COLLECTIONS.PATIENT).add({ data: patientDoc });
      }

      // 检查该账户当前是否还没有默认就诊人（首位自动设为默认）
      const activeBindsRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id, binding_status: 'active' })
        .get();
      const activeBinds = activeBindsRes.data || [];
      const shouldBeDefault = Boolean(default_flag) || activeBinds.length === 0;

      if (shouldBeDefault) {
        for (const ab of activeBinds) {
          if (ab.default_flag) {
            await db.collection(COLLECTIONS.USER_PATIENT).doc(ab._id).update({
              data: { default_flag: false }
            });
          }
        }
      }

      // 检查联合主键 (user_id, patient_id) 是否已存在绑定记录
      const existBindRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id, patient_id: patientDoc.patient_id })
        .limit(1)
        .get();
      let bindDoc;
      if (existBindRes.data && existBindRes.data.length > 0) {
        const eb = existBindRes.data[0];
        if (eb.binding_status === 'active') {
          return fail('该就诊人已在您的有效绑定列表中');
        }
        // 重新授权时清空 unbound_at 并更新 bound_at
        const reBind = {
          relationship_type,
          default_flag: shouldBeDefault,
          bound_at: nowIso,
          binding_status: 'active',
          unbound_at: null
        };
        await db.collection(COLLECTIONS.USER_PATIENT).doc(eb._id).update({ data: reBind });
        bindDoc = { ...eb, ...reBind };
      } else {
        bindDoc = {
          user_id: account.user_id,
          patient_id: patientDoc.patient_id,
          relationship_type,
          default_flag: shouldBeDefault,
          bound_at: nowIso,
          binding_status: 'active',
          unbound_at: null
        };
        await db.collection(COLLECTIONS.USER_PATIENT).add({ data: bindDoc });
      }

      return ok({
        patient: presentPatient(patientDoc, bindDoc),
        his_verify: verifyData
      }, '就诊人添加并实名核验通过');
    }

    // 5. 设为默认就诊人
    if (action === 'setDefaultPatient') {
      const { patient_id } = payload;
      const bindsRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id, binding_status: 'active' })
        .get();
      const binds = bindsRes.data || [];
      const target = binds.find(b => b.patient_id === Number(patient_id));
      if (!target) {
        return fail('未找到有效的就诊人绑定关系');
      }
      for (const b of binds) {
        const nextFlag = b.patient_id === Number(patient_id);
        if (b.default_flag !== nextFlag) {
          await db.collection(COLLECTIONS.USER_PATIENT).doc(b._id).update({
            data: { default_flag: nextFlag }
          });
        }
      }
      return ok({ patient_id: Number(patient_id) }, '已设为默认就诊人');
    }

    // 6. 解除绑定（保留历史订单，非 active 不得为默认）
    if (action === 'unbindPatient') {
      const { patient_id } = payload;
      const bindRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id, patient_id: Number(patient_id), binding_status: 'active' })
        .limit(1)
        .get();
      if (!bindRes.data || bindRes.data.length === 0) {
        return fail('未找到可解除的有效绑定');
      }
      const target = bindRes.data[0];
      const nowIso = new Date().toISOString();
      await db.collection(COLLECTIONS.USER_PATIENT).doc(target._id).update({
        data: {
          binding_status: 'revoked',
          default_flag: false,
          unbound_at: nowIso
        }
      });

      // 若刚解除的是默认就诊人，自动把另一位有效就诊人设为默认
      if (target.default_flag) {
        const rest = await db.collection(COLLECTIONS.USER_PATIENT)
          .where({ user_id: account.user_id, binding_status: 'active' })
          .limit(1)
          .get();
        if (rest.data && rest.data.length > 0) {
          await db.collection(COLLECTIONS.USER_PATIENT).doc(rest.data[0]._id).update({
            data: { default_flag: true }
          });
        }
      }
      return ok({ patient_id: Number(patient_id), unbound_at: nowIso }, '已解除就诊人授权绑定');
    }

    // 7. 重新向目标医院 HIS 核验身份
    if (action === 'reverifyPatient') {
      const { patient_id, hospital_id = 'HOSP_ZJ_ZY1' } = payload;
      const bindRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id, patient_id: Number(patient_id), binding_status: 'active' })
        .limit(1)
        .get();
      if (!bindRes.data || bindRes.data.length === 0) {
        return fail('无权核验该就诊人');
      }
      const patRes = await db.collection(COLLECTIONS.PATIENT)
        .where({ patient_id: Number(patient_id) })
        .limit(1)
        .get();
      if (!patRes.data || patRes.data.length === 0) {
        return fail('就诊人不存在');
      }
      const pat = patRes.data[0];
      const hisRes = await invokeGateway(db, 'hisVerifyIdentity', {
        hospital_id,
        patient_name: pat.patient_name,
        document_type: pat.document_type,
        document_number_plain: decryptText(pat.document_number),
        nationality_code: pat.nationality_code
      });
      const verifyData = hisRes && hisRes.data;
      if (!verifyData || !verifyData.verified) {
        return fail((verifyData && verifyData.reason) || '实名信息核验未通过，请检查证件信息。');
      }
      await db.collection(COLLECTIONS.PATIENT).doc(pat._id).update({
        data: {
          real_name_status: 'verified',
          verified_at: verifyData.verified_at,
          verification_hospital_id: hospital_id
        }
      });
      return ok(verifyData, '实名核验已通过');
    }

    // 8. 查询违约与黑名单记录
    if (action === 'listViolations') {
      const bindRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id })
        .get();
      const patIds = (bindRes.data || []).map(b => b.patient_id);

      const patViol = patIds.length > 0
        ? (await db.collection(COLLECTIONS.PATIENT_VIOLATION).where({ patient_id: _.in(patIds) }).orderBy('occurred_at', 'desc').get()).data || []
        : [];
      const accViol = (await db.collection(COLLECTIONS.PATIENT_VIOLATION)
        .where({ user_id: account.user_id, violation_subject: 'account' })
        .orderBy('occurred_at', 'desc')
        .get()).data || [];

      const map = {};
      [...patViol, ...accViol].forEach(v => { map[v.violation_id] = v; });
      const list = Object.values(map).sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at)));
      return ok({ list });
    }

    // 9. 答辩演示：人工提前解除某条黑名单限制
    if (action === 'releaseBlacklistDemo') {
      const { violation_id } = payload;
      const vRes = await db.collection(COLLECTIONS.PATIENT_VIOLATION)
        .where({ violation_id: Number(violation_id) })
        .limit(1)
        .get();
      if (!vRes.data || vRes.data.length === 0) {
        return fail('未找到违约记录');
      }
      const nowIso = new Date().toISOString();
      await db.collection(COLLECTIONS.PATIENT_VIOLATION).doc(vRes.data[0]._id).update({
        data: { released_at: nowIso }
      });
      return ok({ violation_id: Number(violation_id), released_at: nowIso }, '已提前解除该黑名单限制');
    }

    // 10. 答辩演示：一键取消/清空目标就诊人的爽约与黑名单记录（便于演示后快速恢复干净状态）
    if (action === 'clearViolationsDemo') {
      const { patient_id } = payload;
      const bindRes = await db.collection(COLLECTIONS.USER_PATIENT)
        .where({ user_id: account.user_id })
        .get();
      const patIds = (bindRes.data || []).map(b => b.patient_id);

      let removed = 0;
      if (patient_id) {
        const pid = Number(patient_id);
        if (!patIds.includes(pid)) {
          return fail('无权操作该就诊人的违约记录', 403);
        }
        const delRes = await db.collection(COLLECTIONS.PATIENT_VIOLATION)
          .where({ patient_id: pid })
          .remove();
        removed = (delRes && delRes.stats && delRes.stats.removed) || 0;
      } else {
        const tasks = [
          db.collection(COLLECTIONS.PATIENT_VIOLATION)
            .where({ user_id: account.user_id, violation_subject: 'account' })
            .remove()
        ];
        if (patIds.length > 0) {
          tasks.push(
            db.collection(COLLECTIONS.PATIENT_VIOLATION)
              .where({ patient_id: _.in(patIds) })
              .remove()
          );
        }
        const results = await Promise.all(tasks);
        results.forEach(r => { removed += (r && r.stats && r.stats.removed) || 0; });
      }
      return ok({ removed }, removed > 0 ? `已清空 ${removed} 条爽约与黑名单记录，已恢复正常预约资格。` : '当前暂无需要清空的爽约记录。');
    }

    // 11. 答辩演示：单条撤销指定违约记录
    if (action === 'deleteViolationDemo') {
      const { violation_id } = payload;
      const vRes = await db.collection(COLLECTIONS.PATIENT_VIOLATION)
        .where({ violation_id: Number(violation_id) })
        .limit(1)
        .get();
      if (!vRes.data || vRes.data.length === 0) {
        return fail('未找到该违约记录');
      }
      await db.collection(COLLECTIONS.PATIENT_VIOLATION).doc(vRes.data[0]._id).remove();
      return ok({ violation_id: Number(violation_id) }, '已撤销该条违约记录');
    }

    return fail('暂不支持该操作，请稍后再试。');
  } catch (err) {
    console.error('patientService error:', err);
    return fail('就诊人信息处理异常，请稍后再试。', 500);
  }
};
