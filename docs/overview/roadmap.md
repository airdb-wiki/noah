---
title: 架构决策与演进路线
description: Noah 关键技术选型（ADR）与分阶段架构演进规划
---

本页记录 Noah 架构中的关键设计决策（Architecture Decision Records）及后续演进路线，帮助团队理解「为什么这样设计」以及「下一步向哪里演进」。

## 关键架构决策（ADR）

### ADR-001：模块化单体 + Uber Fx 依赖注入

- **背景**：Noah 覆盖用户认证、主机运维、安全风控、网关治理、企业档案、AI 代理等多个子域，早期由小团队高频迭代。
- **决策**：采用单一 Go 仓库 + `apps/<domain>` 分域目录，通过 `go.uber.org/fx` 组装模块生命周期与数据库迁移，通过 `noah run -a <app>` 控制加载范围。
- **收益**：避免早期拆成十几个微服务带来的部署、链路追踪和跨仓调试成本，同时保持代码边界清晰，未来拆分独立服务只需提取对应 `apps/<domain>` 目录。

### ADR-002：前后端跨域名鉴权（Cookie + `#token` 双模）

- **背景**：前端部署在 `https://airdb.com/noah-web`（及本地 `http://localhost:4321`），后端 API 部署在 Fly.io `https://aid.run`，二者属于不同主域名（Cross-Site）。
- **决策**：
  - 服务端签发 **HS256 JWT**，同时落库 `tbl_user_session` 实现服务端有状态会话与即时吊销。
  - `/api/v1/auth/github/callback` 始终写入 `noah_session` HttpOnly Cookie（保障同源/反向代理场景最佳实践）；当 `login` 携带白名单内的 `?redirect=...` 回调地址时，额外通过 URL Fragment `#token=<jwt>` 交由前端 `/auth/callback` 存入本地并清除地址栏，后续通过 `Authorization: Bearer` 调用接口。
  - `/api/v1/auth/me` 与 `/api/v1/auth/logout` 统一支持 Cookie 和 Bearer 两种凭据提取。
- **收益**：当前跨站部署可通过 Bearer 凭据减少对第三方 Cookie 的依赖，也为未来同源反向代理保留 Cookie 会话方式。

### ADR-003：协议发布与 SDK 接入

- **现状**：`.proto` 维护在 `airdb/noah/apis`，Buf 模块名已配置为 `buf.build/airdb/noah`，后端仍使用仓内的 `noah/gen/go`。
- **规划**：将协议拆到独立仓，由 CI 校验兼容性并发布至 BSR。Go 端接入生成的 SDK，前端按需从 OpenAPI 生成类型。具体步骤见[协议治理规划](/noah/protocols/overview/)。

### ADR-004：数据库方言透明适配

- **背景**：本地开发或历史环境可能使用 MySQL，容器与云原生生产环境（Docker Compose / Fly.io）主推 PostgreSQL 17。
- **决策**：在 `internal/dbmod` 中使用 `xo/dburl` 解析 `database_url`，按 Scheme 自动路由至 `gorm.io/driver/postgres` 或 `gorm.io/driver/mysql`，上层仓储代码保持 SQL 方言无关（避免强绑定单一数据库特有语法）。

---

## 分阶段演进路线

```mermaid title="Noah 架构演进路线图"
flowchart LR
    P1["Phase 1：基础控制面（当前）<br/>• 模块化单体 + Chi + GORM<br/>• GitHub OAuth + 服务端会话<br/>• 主机心跳 / 安全采集入库<br/>• Astro 静态控制面 UI"]
    P2["Phase 2：契约统一与治理<br/>• 独立 noah-apis 推送 BSR<br/>• 统一错误响应模型与鉴权中间件<br/>• 接入 Redis 缓存与限流<br/>• 安全检查升级实时决策引擎"]
    P3["Phase 3：控制面实时化与多端扩展<br/>• 新服务引入 ConnectRPC<br/>• Agent 配置下发（config_updates）<br/>• RBAC 权限与工作区多租户<br/>• 可观测性（Prometheus + OTLP）"]

    P1 --> P2 --> P3
```

### 近期优先补齐项

1. **鉴权保护中间件**：将 `AuthHandler` 的会话校验逻辑抽离为可复用的 Chi 中间件 `RequireAuth`，保护除公开接口外的业务管理 API。
2. **CORS 白名单收敛**：生产环境将 `server.go` 的 `AllowOriginFunc` 从全放行收敛为配置化白名单（`FRONTEND_BASE_URL` 源 + 可选本地开发源）。
3. **心跳下发与实时风控**：打通 `HeartbeatResponse.config_updates` 的服务端配置下发，以及 `SecCheckResponse.action` 的实时放行/拦截决策能力。
4. **可观测性接线**：启用 `internal/cachemod`（Redis）与 Prometheus `/internal/metrics` 指标暴露。
