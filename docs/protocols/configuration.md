---
title: 配置与环境变量参考
description: Noah 后端 YAML 配置结构、环境变量覆盖优先级与 Fly.io Secrets 部署清单
---

Noah 的配置加载由 `pkg/configkit` 负责，遵循 **环境变量 > YAML 配置文件 > 安全默认值** 的优先级规则。

## 配置加载优先级

1. **环境变量（最高优先级）**：适用于 Fly.io Secrets、Docker、Kubernetes 生产部署，非空时自动覆盖 YAML 中对应项。
2. **YAML 配置文件（通过 `-c` 指定，默认 `config.yaml`）**：依次在当前工作目录 `.` 与 `/app/` 查找，支持嵌套 `auth:` 块及顶层兼容别名。
3. **内置默认值**：未配置时自动填充 `FRONTEND_BASE_URL=/noah-web`、`SessionCookieName=noah_session`、`SessionTTLSeconds=604800`（7 天）。

## 鉴权与 OAuth 环境变量清单

| 环境变量 | YAML 字段 (`auth.*`) | 是否必填 | 说明与示例 |
| --- | --- | --- | --- |
| `GITHUB_CLIENT_ID` | `auth.github_client_id` | **必填** | GitHub OAuth App 的 Client ID |
| `GITHUB_CLIENT_SECRET` | `auth.github_client_secret` | **必填** | GitHub OAuth App 生成的 Client Secret |
| `GITHUB_REDIRECT_URI` | `auth.github_redirect_uri` | **必填** | 必须与 GitHub OAuth App 中填写的 Callback URL 完全一致，例如 `https://aid.run/api/v1/auth/github/callback` |
| `FRONTEND_BASE_URL` | `auth.frontend_base_url` | 推荐配置 | 前端根地址，例如 `https://airdb.com/noah-web`（默认 `/noah-web`） |
| `SESSION_SECRET`（别名 `AUTH_SESSION_SECRET` / `JWT_SECRET`） | `auth.session_secret` | **必填** | HS256 JWT 与 OAuth State 签名密钥，建议用 `openssl rand -hex 32` 生成 |
| `AUTH_COOKIE_NAME` | `auth.session_cookie_name` | 可选 | 会话 Cookie 名，默认 `noah_session` |
| `AUTH_COOKIE_DOMAIN` | `auth.cookie_domain` | 可选 | 默认留空（Host-only Cookie）；仅在同主域多子域共享 Cookie 时填写（如 `.airdb.com`），**切勿跨主域名填写** |
| `AUTH_COOKIE_SECURE` | `auth.cookie_secure` | 可选 | 默认自动推断（`https://` 或 `X-Forwarded-Proto: https` 时为 `true`，本地 `http://localhost` 为 `false`） |
| `AUTH_SESSION_TTL_SECONDS` | `auth.session_ttl_seconds` | 可选 | 会话有效期（秒），默认 `604800`（7 天） |

## 完整 YAML 示例（`configs/config.yaml`）

```yaml
addr: 0.0.0.0:8000

redis_url: redis://root:123456@127.0.0.1:6379

# 同时支持 postgres:// 与 mysql://
database_url: postgres://postgres:postgres@127.0.0.1:5432/noah?sslmode=disable

github_webhook_secret: ""

ipdb:
  ipv4: /opt/ipip/ipv4.ipdb
  ipv6: /opt/ipip/ipv6.ipdb

auth:
  github_client_id: ""
  github_client_secret: ""
  github_redirect_uri: "https://aid.run/api/v1/auth/github/callback"
  frontend_base_url: "https://airdb.com/noah-web"
  session_secret: ""
  session_cookie_name: "noah_session"
  session_ttl_seconds: 604800
  cookie_domain: ""
```

## Fly.io 生产环境 Secrets 配置命令

```bash
fly secrets set -a <your-fly-app-name> \
  GITHUB_CLIENT_ID="Ov23li..." \
  GITHUB_CLIENT_SECRET="your_github_client_secret" \
  GITHUB_REDIRECT_URI="https://aid.run/api/v1/auth/github/callback" \
  FRONTEND_BASE_URL="https://airdb.com/noah-web" \
  SESSION_SECRET="$(openssl rand -hex 32)"
```

## `noah-web` 前端环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PUBLIC_API_BASE_URL` | `https://aid.run/api/v1` | 控制面后端 API 基地址；本地全栈联调可改为 `http://localhost:8000/api/v1` |
