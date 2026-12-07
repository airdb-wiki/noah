---
title: 后端业务模块 (noah)
description: Noah Go 控制面 apps/* 目录下的全部核心业务域组件与职责划分
---

`noah` 后端按照领域驱动的思路将业务拆分为多个独立模块放在 `apps/` 下。其中 **7 个核心服务模块** 已接入 HTTP 路由与 Fx 启动流程，另有若干扩展数据域作为后续业务预留。

## 模块组件全景图

```mermaid title="noah 后端模块依赖与路由边界"
flowchart LR
    MUX["bootstrap.Mux (Chi v5)"]

    subgraph Active["已注册 HTTP 路由的活跃模块"]
        USER["apps/user<br/>/api/v1/auth/*<br/>/apis/users/*"]
        INFRA["apps/infra<br/>/apis/infra/v1/*"]
        SEC["apps/security<br/>/apis/v1/sgw/sec/*<br/>/internal/security/*"]
        SGW["apps/sgw<br/>/apis/v1/sgw/*"]
        APIGW["apps/apigw<br/>/v1/user · /v1/sensitive<br/>/v1/ipdb · /v1/openai"]
        COMP["apps/company<br/>/apis/v1/company/*<br/>/apis/company/profile/*"]
        DEF["apps/default<br/>/healthz · /json · /echo<br/>/downloads · /internal/debug"]
    end

    subgraph Extended["已初始化/预留业务域（数据层骨架）"]
        NOTIF["apps/notification<br/>微信用户 / 系统 / 模板"]
        BIZ["apps/audit · mall · delivery<br/>payment · promotion · report<br/>strategy · supply · yummy"]
    end

    MUX --> USER & INFRA & SEC & SGW & APIGW & COMP & DEF
```

## 活跃业务域详解

### 1. `apps/user` — 身份认证与会话管理
- **路由前缀**：`/api/v1/auth/*`、`/apis/users/*`
- **核心文件**：
  - `handlers/github_oauth.go`：实现 GitHub OAuth 登录跳转、回调换 Token、拉取 `/user` 与 `/user/emails`、账号 Upsert、会话签发、`/me` 校验与 `/logout` 服务端吊销。
  - `handlers/jwt.go`：基于标准库 `crypto/hmac` + `crypto/sha256` 实现零第三方依赖的 HS256 JWT 签发/验签，以及签名版 `noah_oauth_state` Cookie（内置防篡改 `nonce`、过期时间与白名单 `redirect`）。
  - `data/repos/oauth_account.go` & `data/repos/session.go`：封装 `oauth_accounts` 与 `tbl_user_session` 读写。

### 2. `apps/infra` — 主机基础设施与运维采集
- **路由前缀**：`/apis/infra/v1/*`
- **核心能力**：
  - `POST /apis/infra/v1/host/heartbeat`：接收 `noah-agent` 上报的宿主机资产与心跳信息（IP、Hostname、Arch、OS、Kernel、SystemInfo、Environment），使用 `protovalidate` 校验必填项后落库 `InfraHostHeartbeat`。
  - `GET/POST /apis/infra/v1/motd/{hostname}` 与 `/linux/{hostname}`：记录宿主机 SSH/MOTD 访问日志。
  - `GET /apis/infra/v1/linux/count`：统计宿主机访问记录数。

### 3. `apps/security` — 安全风控与请求指纹采集
- **路由前缀**：`/apis/v1/sgw/sec/*`、`/internal/security/*`
- **核心能力**：
  - `POST /apis/v1/sgw/sec/check`：接收网关上报的请求元数据（`user_agent`、`fingerprint_ja3`、`fingerprint_h2`、`client_ip`、`method`、`url`、`req_headers`、`req_body`、`protocol`、`request_id`）并落库至 `SecurityCheckRequest`，供后续风控分析与策略引擎消费。
  - `GET /apis/v1/sgw/sec/check` & `GET /internal/security/check`：安全子系统健康探针。

### 4. `apps/sgw` — 服务网关元数据管理
- **路由前缀**：`/apis/v1/sgw/*`
- **核心能力**：
  - 提供网关域名（`GatewayDomain`）查询。`/dns`、`/cert` 和 `/alb` 当前复用域名查询，返回相同的域名数据。

### 5. `apps/apigw` — API 网关、IP 库、敏感词与 AI 代理
- **路由前缀**：`/v1/*`
- **核心能力**：
  - **AI 代理**：`/v1/openai/*` 将 OpenAI 兼容请求代理转发至上游模型服务。
  - **IP 情报库**：`/v1/ipdb/datacenter/*` 与 `/v1/ipdb/clientip/*` 管理数据中心网段与客户端 IP 归属（覆盖 IPIP、IP2Location、IP2Proxy、CloudProvider 等表模型）。
  - **敏感词管理**：`/v1/sensitive/*` 管理按分类与国家码划分的敏感词词库。
  - **用户与 SSH 公钥**：`/v1/user/*`、`/v1/user/keys`（结合 `pkg/hostkit` 拉取 GitHub SSH 公钥）及 API Key 管理 `/v1/user/key/*`。

### 6. `apps/company` — 企业档案与数据导入
- **路由前缀**：`/apis/v1/company/*`、`/apis/company/profile/*`
- **核心能力**：
  - 管理新加坡企业档案（UEN、SSIC 行业分类、官网、地址与状态）。
  - `POST /apis/company/profile/sg-business:upload`：严格校验 JSON 载荷（拒绝重复键、非法 UTF-8 与尾随垃圾数据）并落库上传记录。

### 7. `apps/default` — 平台基础、诊断与文件工具
- **路由前缀**：`/`、`/internal/*`
- **核心能力**：
  - 健康检查 `/healthz`、接口列表 `/help` & `/apis`、请求回显 `/echo` & `/info`。
  - 客户端 IP / 指定 IPv4 & IPv6 地理信息查询 `/json`、`/{ip}/json`。
  - 文件上传 `/upload` 与静态下载 `/downloads/*`。
  - 内部运维端点包括 `/internal/metrics`（当前返回 `ok`）和 `/internal/debug/pprof/*`。
