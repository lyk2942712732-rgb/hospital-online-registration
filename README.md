# 医院在线预约挂号系统（微信小程序 + 微信云开发）

本项目为软件工程课程大作业的全栈实现，基于 **微信小程序 + 微信云开发（CloudBase）** 构建，严格对齐《医院在线预约挂号系统》设计文档与数据库数据字典中的 16 张正式业务表与 28 个功能叶子节点。

## 一、核心特性

- **全省多院资源目录（Mock HIS 隔离架构）**：覆盖浙江省全部 11 个地级市、15 家医院、22 个院区、124 个科室（21 个专科类别）、259 位执业医生（含多点执业医生）及未来 14 天排班号源。医院档案、排班与院内挂号数据全部封装在独立模拟 HIS 集合中，平台业务库通过同步机制维护查询副本。
- **完整预约挂号状态机**：支持需预付（锁号 → 限时 15 分钟支付 → HIS 确认发证）与免预付（直连 HIS 确认）双链路，支持付款前/付款后取消预约、预约过期号源拦截、同就诊人同日同院同科防重挂、超时关单释号、已付挂号失败自动触发异常退款与沿用原单号重试。
- **高并发与幂等保护**：通过原子 CAS 条件更新与确定性业务 `_id`（`REQ_` / `LOCK_` / `REG_` / `PAY_` / `REF_` / `NTF_` / `AUTH_wechat_`）防御多用户并发抢号、重复提交与重复支付/退款。
- **版本化规则治理（管理员后台）**：内置管理员专属规则配置台，支持按医院维护 15 项业务规则并按 `rule_version` 递增留痕生效，订单始终快照绑定下单时的规则版本。
- **违约与黑名单机制**：按医院规则统计爽约次数并在超限时自动触发黑名单拦截（保留急诊窗口指引），支持答辩演示一键预置与清空/解除。
- **多语言与 28 节点答辩调试台**：支持 `简体中文 / English / 日本語` 实时切换，并提供 28 个功能叶子节点的一键直达入口与 HIS/支付/退款异常分支模拟开关。

## 二、项目结构

```text
├── miniprogram/                 # 微信小程序前端
│   ├── pages/                   # 首页、医院/科室/医生/排班、确认预约、订单与详情、
│   │                            # 交易记录、就诊人管理、消息中心、个人中心、管理员规则台、演示调试台
│   └── utils/                   # 云函数封装(api.js)、状态常量(constants.js)、多语言(i18n.js)
├── cloudfunctions/              # 微信云开发云函数
│   ├── seedInit/                # 数据库建表、全量模拟 HIS 数据初始化与副本同步
│   ├── mockGateway/             # 独立模拟医院 HIS 与第三方支付/退款网关（HMAC-SHA256 验签）
│   ├── patientService/          # 登录建档、8 类证件 AES-256-GCM 加密脱敏、亲友授权与黑名单查询
│   ├── resourceService/         # 城市/医院/科室/医生/疾病多维检索与 HIS 排班同步
│   ├── appointmentService/      # 预约校验、防重锁号、HIS 确认/查单/取消退号、消息通知与爽约管控
│   ├── paymentRefundService/    # 支付建单、回调验签、到期核对关单、异常退款与原单号重试
│   └── _shared/                 # 云函数公共逻辑源码
├── cloudbaserc.json             # CloudBase 云函数配置
└── project.config.json          # 微信小程序项目配置
```

## 三、数据库集合设计

1. **16 张正式业务表**：
   `user_account`、`user_auth`、`patient`、`user_patient`、`hospital`、`campus`、`department`、`doctor`、`doctor_hospital`、`schedule`、`booking_rule`、`appointment`、`payment_order`、`refund_order`、`patient_violation`、`notification`
2. **外部系统隔离模拟表**：
   `mock_his_catalog`、`mock_his_schedule`、`mock_his_registration`、`mock_pay_transaction`、`mock_debug_config`

## 四、本地运行与部署

1. 使用 **微信开发者工具** 打开本项目根目录，在 `project.config.json`、`miniprogram/app.js`、`miniprogram/envList.js` 与 `cloudbaserc.json` 中配置你自己的小程序 `AppID` 与云开发环境 ID。
2. 依次部署 `cloudfunctions/` 下的 6 个核心云函数（`seedInit`、`mockGateway`、`patientService`、`resourceService`、`appointmentService`、`paymentRefundService`），并在云端安装依赖。
3. 首次启动小程序后，进入「个人中心 → 演示调试台」或直接调用 `seedInit` 完成集合初始化与模拟 HIS 数据同步即可体验完整流程。
