// 小程序云函数统一调用封装（含人性化错误翻译层，屏蔽底层冷冰冰的技术堆栈）
const ENV_ID = 'cloud1-d0gwni9sr84de1bfe';

function toFriendlyError(rawErr) {
  const rawMsg = String((rawErr && (rawErr.message || rawErr.errMsg)) || rawErr || '');
  // 业务层主动返回的清晰中文提示（不含底层技术前缀/URL/errCode），直接原样保留
  const isTechError = /errCode|errMsg|cloud\.callFunction|FUNCTIONS_|TIME_LIMIT|timed out|https?:\/\/|collection\.|ResourceNotFound|TypeError|ReferenceError|SyntaxError|request:fail|socket|ECONN|ETIMEDOUT|trace:/i.test(rawMsg);

  if (!isTechError && rawMsg.trim().length > 0) {
    return rawMsg;
  }

  // 底层技术错误精准转译为温暖、带操作建议的人话
  if (/504003|timed out|TIME_LIMIT_EXCEEDED|timeout/i.test(rawMsg)) {
    return '当前请求响应较慢，请稍后再试；若刚提交了预约或支付，请先到「我的预约」确认结果，避免重复操作。';
  }
  if (/network|request:fail|ERR_INTERNET|ECONN|socket/i.test(rawMsg)) {
    return '网络连接不太顺畅，请检查手机网络后重试。';
  }
  if (/502005|collection not exists|ResourceNotFound/i.test(rawMsg)) {
    return '系统数据正在准备中，请下拉刷新或稍后再试。';
  }
  if (/501001|permission|auth|not login|403/i.test(rawMsg)) {
    return '登录状态已过期或暂无权限，请退出后重新进入小程序再试。';
  }
  if (/504002|FUNCTIONS_EXECUTE_FAIL/i.test(rawMsg)) {
    return '服务暂时有点繁忙，请稍等片刻后重试。';
  }
  return '服务开了一点小差，请稍后再试。';
}

function callCloud(name, action, payload = {}, options = {}) {
  const { showLoading = false, loadingTitle = '处理中...' } = options;
  if (showLoading) {
    wx.showLoading({ title: loadingTitle, mask: true });
  }
  return wx.cloud.callFunction({
    name,
    data: { action, payload }
  }).then(res => {
    if (showLoading) wx.hideLoading();
    const result = res && res.result;
    if (!result) {
      throw new Error('服务暂时没有响应，请稍后重试。');
    }
    if (result.code !== 0) {
      const err = new Error(toFriendlyError(result.message || '操作未能完成，请稍后重试。'));
      err.code = result.code;
      err.data = result.data;
      throw err;
    }
    return result;
  }).catch(err => {
    if (showLoading) wx.hideLoading();
    // 开发者控制台保留原始错误便于排查，弹给用户的始终是人性化提示
    console.error(`[callCloud ${name}.${action}]`, err);
    const friendly = new Error(toFriendlyError(err));
    friendly.code = err.code || 500;
    friendly.data = err.data || null;
    throw friendly;
  });
}

function genRequestToken() {
  return 'REQ_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10).toUpperCase();
}

function formatDateTime(isoStr) {
  if (!isoStr) return '--';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return String(isoStr);
  const bj = new Date(d.getTime() + 8 * 3600 * 1000);
  const y = bj.getUTCFullYear();
  const m = String(bj.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bj.getUTCDate()).padStart(2, '0');
  const hh = String(bj.getUTCHours()).padStart(2, '0');
  const mm = String(bj.getUTCMinutes()).padStart(2, '0');
  const ss = String(bj.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
}

function formatShortDateTime(isoStr) {
  const full = formatDateTime(isoStr);
  return full === '--' ? '--' : full.slice(0, 16);
}

module.exports = {
  ENV_ID,
  toFriendlyError,
  callCloud,
  genRequestToken,
  formatDateTime,
  formatShortDateTime
};
