---
title: 整体系统架构图
description: Noah 物联网设备与集群管理中心的控制面、前端控制台、宿主机代理与外部依赖
---

Noah 面向物联网设备、集群及相关基础设施的统一管理，采用中心化控制面和轻量客户端的分层架构。下图展示浏览器控制台、宿主机 Agent、边缘组件和外部调用方与控制面的交互。

## 端到端系统架构图

```mermaid title="Noah 整体系统架构" caption="覆盖接入端、控制面 HTTP 接入层、领域业务模块、基础组件与外部数据及身份依赖"
flowchart TB
    subgraph Clients["接入端 / 消费方"]
        WEB["noah-web 控制台<br/>Astro + React<br/>https://airdb.com/noah-web"]
        AGENT["noah-agent 守护进程<br/>Linux 宿主机<br/>心跳 / MOTD 采集"]
        EDGE["边缘网关 / WAF<br/>安全请求上报"]
        CLI["开发者 / 外部调用方<br/>REST / Swagger / SSH Keys"]
    end

    subgraph ControlPlane["Noah 控制面后端（Go · https://aid.run）"]
        subgraph Ingress["HTTP 接入与中间件层（internal/bootstrap）"]
            CHI["Chi v5 Router<br/>Logger · Recoverer · CleanPath · CORS"]
        end

        subgraph Domains["业务领域模块（apps/*）"]
            D_USER["user<br/>GitHub OAuth / JWT / 会话"]
            D_INFRA["infra<br/>主机心跳 / MOTD / 访问统计"]
            D_SEC["security<br/>请求指纹采集 / 健康检查"]
            D_SGW["sgw<br/>网关域名查询"]
            D_APIGW["apigw<br/>OpenAI 代理 / IPDB / 敏感词 / Keys"]
            D_COMP["company<br/>企业档案 / SG 商业数据上传"]
            D_DEF["default<br/>健康检查 / IP 查询 / 上传下载 / pprof"]
        end

        subgraph Core["基础设施与工具层（internal/* & pkg/*）"]
            CFG["pkg/configkit<br/>Viper YAML + Env"]
            DBMOD["internal/dbmod<br/>GORM + dburl 双驱"]
            CACHE["internal/cachemod<br/>Redis Client"]
            TOOLKIT["pkg/ipkit · uakit · hostkit<br/>internal/sensitivemod"]
        end
    end

    subgraph Storage["数据与外部服务"]
        DB[("PostgreSQL 17 / MySQL<br/>业务表 + oauth_accounts + tbl_user_session")]
        REDIS[("Redis<br/>缓存 / 会话扩展")]
        IPIP[("IPIP 本地离线库<br/>IPv4 / IPv6")]
        GITHUB["GitHub OAuth & API<br/>/authorize · /access_token<br/>/user · /user/emails"]
        OPENAI["OpenAI / LLM Upstream"]
    end

    WEB -->|"HTTPS JSON + Bearer/Cookie"| CHI
    AGENT -->|"HTTPS POST"| CHI
    EDGE -->|"HTTPS POST"| CHI
    CLI -->|"HTTPS"| CHI

    CHI --> D_USER & D_INFRA & D_SEC & D_SGW & D_APIGW & D_COMP & D_DEF

    D_USER --> DBMOD
    D_USER -->|"OAuth2 换取令牌与用户信息"| GITHUB
    D_INFRA & D_SEC & D_SGW & D_COMP --> DBMOD
    D_APIGW --> DBMOD
    D_APIGW --> TOOLKIT
    D_APIGW -->|"代理转发"| OPENAI
    D_DEF --> TOOLKIT

    CFG -.->|"注入配置"| ControlPlane
    DBMOD --> DB
    CACHE -.-> REDIS
    TOOLKIT --> IPIP
```

## 分层职责说明

### 1. 接入端层（Clients）
- **`noah-web`**：静态部署的控制面前端，通过 `src/lib/api.ts` 统一访问控制面 API，提供概览仪表盘、服务实例管理、节点拓扑、GitHub 登录与账号态展示。
- **`noah-agent`**：部署在 Linux 节点上的轻量级客户端，周期性向 `/apis/infra/v1/host/heartbeat` 上报主机资产（IP、Hostname、OS、Kernel、Arch、Environment），并采集 MOTD/登录访问记录。
- **边缘安全与外部系统**：边缘网关上报 TLS JA3 / HTTP2 指纹与请求元数据至 `/apis/v1/sgw/sec/check`；运维脚本或外部调用方获取用户 GitHub SSH 公钥、查询 IP 信息或经由 `/v1/openai/*` 调用模型代理。

### 2. HTTP 接入层（`internal/bootstrap`）
- 统一由 `chi.NewMux()` 构建 HTTP 路由树，挂载全局中间件：
  - `middleware.Logger`：请求访问日志
  - `middleware.Recoverer`：Panic 捕获与保护
  - `middleware.CleanPath`：规范化多余斜杠路径
  - `cors.Handler`：跨域请求与预检支持（开启 `AllowCredentials: true`）
- 通过 Uber Fx 自动收集并调用各个业务域的 `Register(deps)` 完成路由注册，各业务域间路由互不侵入。

### 3. 业务领域层（`apps/*`）
每个业务域保持一致的垂直分层结构：
```text
apps/<domain>/
├── fx.go                # 汇总 data.FxOptions() 与 AutoMigrate 生命周期钩子
├── handlers/ 或 controllers/
│   ├── register.go      # 通过 fx.In 注入 Mux 与 Repo，挂载领域路由
│   └── *.go             # HTTP 处理器与请求校验（protovalidate）
└── data/
    ├── fx.go            # 向 Fx 容器提供该领域所有 *Repo 构造器
    ├── migrate.go       # GORM AutoMigrate 注册表模型
    ├── repos/           # 数据访问层（封装 GORM 查询与 Upsert）
    └── schema/          # GORM 实体模型定义与表名映射
```

### 4. 基础能力与外部依赖层
- **存储双驱（`internal/dbmod`）**：通过 `database_url` 自动选择 PostgreSQL 或 MySQL，支持本地开发与云端托管数据库平滑切换。
- **外部身份源（GitHub OAuth）**：`apps/user` 直接集成 GitHub OAuth 2.0 授权码模式，不引入重型第三方 SDK，确保鉴权链路可控、可单测。
- **离线地理与内容能力**：`pkg/ipkit` 读取本地 IPIP 数据文件提供低延迟 IPv4/IPv6 解析；`internal/sensitivemod` 基于 `sensfilter` 提供敏感词过滤。
