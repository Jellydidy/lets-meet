# Lets Meet · 多人公平中间点（京沪首发版）

## 1. 项目概括

**Lets Meet** 是一款面向微信生态的独立小程序产品，解决朋友聚餐、约会、周末面基时“大家住在不同城区，去哪碰头最公平”的高频痛点；底层共用城市轨交空间可达性引擎，后续可平滑延展至「个人/情侣租房通勤等时圈」。

- **首发城市**：北京（核心 9 条轨交线、86 站、19 精选商圈）、上海（核心 11 条轨交线、58 站、18 精选商圈）
- **核心理念**：通过自研轻量状态空间轨交图引擎 + 商圈适宜度权重，在 **0 外部地图 API 调用成本**下实现毫秒级多源公平寻优，同时支持微信群零门槛多人协作与投票拍板。

---

## 2. 技术栈说明

| 模块 | 技术选型 | 说明 |
|---|---|---|
| 工程组织 | `pnpm` Workspace Monorepo + TypeScript 5.8 | 前后端 100% 共享核心算法与 Zod 协议 |
| 小程序端 | 原生微信小程序 + TypeScript + `<map>` | 原生地图组件最稳；通过 `esbuild` 打包同构引擎到本地 `lib/engine.js` |
| 核心引擎 | `@lets-meet/core` + `@lets-meet/city-data` | `(stationId, lineId)` 状态空间多源 Dijkstra + 换乘惩罚 + 公平目标函数 |
| 后端服务 | Node 22 + Hono + Zod + Drizzle ORM + PostgreSQL | 轻量容器，原生适配**微信云托管（CloudRun）**，免域名备案 |
| 测试 | Vitest | 覆盖城市图连通性校验、核心公平算法、Hono 房间全链路 API |

---

## 3. 快速上手

### 3.1 安装依赖

```bash
pnpm install
```

### 3.2 运行全量测试、构建与类型检查

```bash
pnpm gen:assets
pnpm verify
```

`pnpm verify` 会依次运行 `pnpm test`、`pnpm build`（含 `pnpm sync:mp` 打包小程序同构引擎 `apps/miniprogram/miniprogram/lib/engine.js`）与 `pnpm typecheck`。

### 3.3 本地启动后端（可选）

```bash
pnpm dev:server
```

默认监听 `http://127.0.0.1:3000`。未配置 `DATABASE_URL` 时自动使用内存存储模式；配置 PostgreSQL 后执行 `pnpm --filter @lets-meet/server db:migrate` 即可自动应用 `apps/server/sql/001_init.sql` 切换持久化模式。如配置 `TENCENT_MAP_KEY`，`POST /api/rooms/:code/verify` 将自动启用外部地图精准耗时校验并写入 `route_eta_cache` 分层缓存。

### 3.4 微信开发者工具运行小程序

1. 先执行 `pnpm sync:mp` 生成 `apps/miniprogram/miniprogram/lib/engine.js`。
2. 用微信开发者工具导入目录 `apps/miniprogram`（测试阶段默认使用 `touristappid`，真机预览/上线时替换为你的个人小程序 AppID）。
3. 默认 `apps/miniprogram/miniprogram/config.ts` 中 `API_MODE` 为 `'local'`，**无需启动后端即可立即体验首页快算与本地演示房间**；联调本地后端时改为 `'http'`，上线微信云托管时改为 `'cloudrun'` 并填入 `CLOUD_ENV` / `CLOUD_SERVICE`。

---

## 4. 项目目录结构

```text
lets-meet/
├── apps/
│   ├── miniprogram/            # 原生 TS 微信小程序
│   │   ├── miniprogram/
│   │   │   ├── pages/
│   │   │   │   ├── index/      # 首页：京沪切换、单人快算 Demo、地图连线、发起群局
│   │   │   │   ├── picker/     # 出发地选点：地铁/商圈拼音秒搜 + 出行方式 + 地图选点
│   │   │   │   ├── room/       # 微信群多人房间：转发卡片、策略切换、投票、导航
│   │   │   │   └── about/      # 引擎实测指标与架构说明页
│   │   │   ├── services/api.ts # local / http / wx.cloud.callContainer 三模式统一适配
│   │   │   └── lib/engine.js   # esbuild 同步生成的同构引擎产物
│   │   └── project.config.json
│   └── server/                 # 微信云托管 Hono 后端
│       ├── sql/001_init.sql    # PostgreSQL 建表 DDL（全中文注释）
│       ├── src/                # Hono 路由、Drizzle Schema、CloudRun 鉴权中间件与单测
│       └── Dockerfile          # 多阶段 Node 22 Alpine 容器镜像（PORT=80）
├── packages/
│   ├── shared/                 # 前后端共享 TypeScript 类型与 Zod Schema
│   ├── city-data/              # 北京、上海轨交拓扑、大站换乘惩罚、热门商圈与连通性校验
│   └── core/                   # 纯 TS 状态空间图搜索、混合出行估算与公平目标函数
├── scripts/
│   ├── mp-engine-entry.ts      # 小程序端引擎导出入口
│   └── sync-miniprogram.mjs    # esbuild 同步构建脚本
└── pnpm-workspace.yaml
```

---

## 5. 核心功能与技术亮点

- **状态空间换乘建模**：将站点按 `(stationId, lineId)` 拆分为状态节点，显式建模西直门、国贸、东直门、人民广场、世纪大道、徐家汇等大换乘站的步行与候车惩罚，并支持展示途经站摘要。
- **帕累托公平策略 + 商圈别名秒搜**：支持 `最公平`、`总耗时最短`、`照顾某人` 三种策略；内置京沪热门商圈中英文/拼音别名（如 `sanlitun`、`iapm`、`heshenghui`、`wukanglu`）。
- **分层精准耗时缓存校验**：通过 `POST /api/rooms/:code/verify` 对 Top 推荐点按时段桶（早晚高峰/平峰/周末）与 ~250m 起点网格缓存，有 `TENCENT_MAP_KEY` 时按需校准，无 Key 时无缝降级至轨交图估算。
- **完整微信群裂变体验**：支持房间码直达、最近约局记录、成员就地编辑、前台 5 秒轻量轮询、Canvas 2D 一键生成「聚会决策海报」预览转发、以及 `PUT` 方法全端兼容微信云托管与 iOS 端。

---

## 6. 微信云托管部署步骤

1. 在微信公众平台开通「微信云托管」，参考 [apps/server/container.config.json](apps/server/container.config.json) 新建服务（如 `lets-meet-server`），构建目录选择仓库根目录，Dockerfile 路径填写 `apps/server/Dockerfile`，监听端口 `80`。
2. 如需持久化房间数据，配置 PostgreSQL 实例并执行 `pnpm --filter @lets-meet/server db:migrate`（或直接执行 `apps/server/sql/001_init.sql`），在云托管环境变量中注入 `DATABASE_URL`（可选注入 `TENCENT_MAP_KEY` 开启精准耗时校准）。
3. 将 `apps/miniprogram/miniprogram/config.ts` 中的 `API_MODE` 改为 `'cloudrun'`，填入对应 `CLOUD_ENV` 与 `CLOUD_SERVICE` 即可通过 `wx.cloud.callContainer()` 免域名备案直连服务（请求自动携带 `x-wx-openid`）。

---

## 7. 常见问题 & 注意事项

- **打开微信开发者工具提示找不到 `lib/engine.js`**：在仓库根目录执行 `pnpm sync:mp` 即可生成。
- **地图选点 `wx.chooseLocation` 权限**：真机使用时需在小程序后台「隐私保护指引」声明位置信息用途；不授权也可直接使用内置京沪地铁站与商圈本地搜索。
