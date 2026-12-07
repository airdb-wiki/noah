---
title: 部署与跨站网络拓扑
description: Fly.io 控制面部署、静态前端托管、Docker 构建以及前后端跨域名网络拓扑
---

Noah 采用 **前后端分离独立部署** 策略：静态控制面托管在主站域名，Go 控制面 API 托管在 Fly.io 边缘节点，宿主机 Agent 通过公网 HTTPS 回连控制面。

## 生产网络与部署拓扑图

```mermaid title="Noah 生产部署与跨站访问拓扑"
flowchart TB
    USER["用户浏览器<br/>Chrome / Safari"]
    HOSTS["分布于多区域的 Linux 宿主机<br/>运行 noah-agent"]

    subgraph WebEdge["前端托管（airdb.com）"]
        STATIC["noah-web 静态站点<br/>https://airdb.com/noah-web<br/>Astro Static Build"]
    end

    subgraph FlyCloud["Fly.io 托管（aid.run）"]
        FLY_PROXY["Fly Edge Proxy<br/>TLS 终止 / HTTP2 / zstd"]
        NOAH_APP["noah 容器<br/>Alpine 3.24 + CGO_ENABLED=0 二进制<br/>/opt/app/noah run"]
        FLY_SECRETS["Fly Secrets<br/>GITHUB_CLIENT_ID / SECRET<br/>SESSION_SECRET / DATABASE_URL"]
    end

    subgraph DataTier["数据与外部服务"]
        PG[("PostgreSQL 17<br/>(noah-db / 托管 PG)")]
        GH["GitHub OAuth & REST API<br/>github.com / api.github.com"]
    end

    USER -->|"1. 访问页面"| STATIC
    USER -->|"2. OAuth 登录跳转<br/>?redirect=https://airdb.com/noah-web/auth/callback"| FLY_PROXY
    USER -->|"5. API 请求<br/>Authorization: Bearer JWT"| FLY_PROXY
    HOSTS -->|"心跳 / MOTD 上报"| FLY_PROXY

    FLY_PROXY --> NOAH_APP
    FLY_SECRETS -.->|"环境变量注入"| NOAH_APP
    NOAH_APP --> PG
    NOAH_APP <-->|"3. 换取 access_token & 拉取 /user"| GH
    NOAH_APP -.->|"4. 302 跳回前端 #token=JWT"| USER
```

## 容器构建策略（`build/Dockerfile`）

`noah` 使用双阶段 Docker 构建，产出极小的 Alpine 运行时镜像：

1. **Builder 阶段（`golang:1.27-alpine`）**：
   - 先拷贝 `go.mod` / `go.sum` 执行 `go mod download` 利用构建缓存。
   - 静态编译：`CGO_ENABLED=0 GOOS=linux go build -buildvcs=false -ldflags '-w -s' -o noah cmd/noah/main.go`。
2. **Runtime 阶段（`alpine:3.24`）**：
   - 安装 `tzdata`、`ca-certificates`（GitHub HTTPS 请求必备）及基础诊断工具。
   - 拷贝二进制至 `/opt/app/noah`，启动命令 `CMD ["/opt/app/noah", "run"]`。

:::caution[配置与密钥安全边界]
镜像默认拷贝 `configs/config.exmaple.yaml` 作为 `/opt/app/config.yaml` 兜底模板，**切勿将真实的 `GITHUB_CLIENT_SECRET`、`SESSION_SECRET` 或数据库密码打进镜像**。生产环境统一通过 `fly secrets set` 注入环境变量，由 `pkg/configkit.ResolveAuthConfig()` 自动覆盖 YAML 默认值。
:::

## 本地开发拓扑（`build/docker-compose.yaml`）

本地研发支持两种高效组合：

| 模式 | 前端地址 | 后端地址 | 数据库 | 鉴权模式 |
| --- | --- | --- | --- | --- |
| **本地全栈联调** | `http://localhost:4321/noah-web` | `http://localhost:8000` | Docker Compose `postgres:17` | 同站 Cookie + `#token` 均可用（自动设置 `Secure=false`） |
| **本地前端连线上后端** | `http://localhost:4321/noah-web` | `https://aid.run` | 线上数据库 | 后端白名单放行 `localhost` redirect，通过 `#token` + `Bearer` 鉴权 |

## 两种演进部署模式对比

| 维度 | 当前模式：双主域名分离（`airdb.com` + `aid.run`） | 未来可选：同源反代聚合（`airdb.com/noah-web` + `airdb.com/api`） |
| --- | --- | --- |
| 运维复杂度 | 低，前后端完全独立部署 | 中，需要 Nginx / Cloudflare Worker / 网关做路径反代 |
| 鉴权凭据 | URL Fragment `#token` + `Authorization: Bearer`（规避第三方 Cookie 拦截） | 纯 `HttpOnly; SameSite=Lax; Secure` Cookie（抗 XSS 能力更强） |
| CORS 要求 | 需要精确配置 `Access-Control-Allow-Origin` 与 `AllowCredentials` | 同源请求无需 CORS 预检 |
