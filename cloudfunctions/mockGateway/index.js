const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const { invokeGateway } = require('./gatewayCore');
const { fail } = require('./common');

exports.main = async (event) => {
  try {
    const { action, payload = {} } = event || {};
    return await invokeGateway(db, action, payload);
  } catch (err) {
    console.error('mockGateway error:', err);
    return fail('当前服务繁忙，请稍后再试。', 500);
  }
};
