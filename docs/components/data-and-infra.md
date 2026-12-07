---
title: 数据存储与基础能力
description: 核心数据表 ER 关系图、dbmod 双数据库适配、缓存与内部工具包说明
---

Noah 的基础设施能力沉淀在 `internal/`（仅限本仓内部装配）与 `pkg/`（可复用纯工具包）两层目录中，持久层统一由 GORM 驱动。

## 核心数据模型 ER 图

```mermaid title="Noah 核心数据表 ER 关系图" caption="覆盖身份鉴权、主机心跳、安全风控、网关域名与企业档案核心表"
erDiagram
    oauth_accounts ||--o{ tbl_user_session : "user_id -> id"
    oauth_accounts {
        uint id PK
        string provider "default: github"
        bigint github_id UK "唯一索引"
        string username "GitHub login"
        string name
        string email
        string avatar_url
        datetime created_at
        datetime updated_at
    }

    tbl_user_session {
        uint id PK
        string session UK "随机 jti 唯一索引"
        uint user_id FK "oauth_accounts.id"
        bigint github_id
        string encryption "HS256 / AES"
        bigint issued_at
        bigint expired_at
        bigint revoked_at "nullable 吊销时间戳"
    }

    infra_host_heartbeat {
        uint id PK
        string ip
        string hostname
        string arch
        string os
        string kernel
        string system_info
        string environment
        datetime created_at
    }

    infra_linux_motd {
        uint id PK
        string hostname
        string action
        datetime created_at
    }

    security_check_request {
        uint id PK
        string request_id
        string client_ip
        string user_agent
        string fingerprint_ja3
        string fingerprint_h2
        string method
        string url
        string protocol
    }

    gateway_domain {
        uint id PK
        string domain
        string provider
        int status
        datetime updated_at
    }
```

## `internal/` 内部核心模块

| 包路径 | 职责说明 | 关键实现 |
| --- | --- | --- |
| **`internal/bootstrap`** | HTTP Server 与 Chi 路由工厂、Uber Fx 总装入口 | `NewMux()` 配置 Logger/Recoverer/CleanPath/CORS；`FxOptions()` 汇总所有业务域 Handler 注册 |
| **`internal/dbmod`** | 统一数据库连接池与方言适配 | 通过 `xo/dburl` 解析 `database_url`，自动识别 `postgres`/`postgresql`/`pgx`/`pq` 与 `mysql` 方言 |
| **`internal/cachemod`** | Redis 客户端封装 | 基于 `go-redis/v8` 连接 Redis 并执行 `Ping` 探活（预留给分布式限流与缓存） |
| **`internal/sensitivemod`** | 文本敏感词检测 | 基于 `sensfilter` 构建敏感词过滤器 |

## `pkg/` 通用基础工具包

| 包路径 | 职责说明 | 典型调用方 |
| --- | --- | --- |
| **`pkg/configkit`** | 全局配置加载与环境变量覆盖 | `Init()` 读取 YAML；`ResolveAuthConfig()` 将 `GITHUB_*`、`FRONTEND_BASE_URL`、`SESSION_SECRET` 等环境变量按最高优先级合并并填充安全默认值 |
| **`pkg/ipkit`** | IP 归属地与地理位置解析 | 加载 IPIP 离线库（IPv4/IPv6），服务于 `/{ip}/json` 与 IPDB 模块 |
| **`pkg/uakit`** | User-Agent 解析工具 | 识别客户端浏览器、操作系统与设备特征 |
| **`pkg/hostkit`** | 主机与 GitHub 公钥拉取 | 通过 GitHub 用户名获取 SSH 公钥列表，服务于 `/v1/user/keys` |
| **`pkg/monitorkit`** | 监控指标辅助封装 | 配合 Prometheus 客户端做指标采集 |

## 数据访问层约定

1. **Context 透传**：所有新建 Repo（如 `OAuthAccountRepo`、`UserSessionRepo`）统一使用 `r.Conn.WithContext(ctx)`，确保请求取消或超时能够正确中断慢查询。
2. **方言无关 Upsert**：为了同时兼容 PostgreSQL 和 MySQL，`UpsertGitHubAccount` 采用标准查询 + 更新/插入事务语义，并在新登录未返回邮箱时保留既有已验证邮箱。
3. **自动迁移**：每个领域通过 `apps/<domain>/data/migrate.go` 注册自己的 GORM 模型，在 Fx 启动时自动执行 `AutoMigrate`，新增列与索引平滑演进不破坏存量数据。
