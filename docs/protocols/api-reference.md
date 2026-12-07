---
title: HTTP API 接口总览
description: Noah 控制面核心 HTTP 路由、鉴权方式与请求示例
---

本页根据 `noah` 源码列出核心 HTTP 路由。生产入口为 `https://aid.run`，实际可达范围取决于启用的模块和部署侧访问策略。JSON 请求字段使用 `snake_case`。

会话接口在各自的处理函数中检查凭据。业务路由未统一接入 Noah 会话鉴权，OpenAI 代理使用单独的 Bearer 凭据。运维路由应由部署侧限制访问。

## 1. 认证与会话接口（`/api/v1/auth`）

| 方法 | 路径 | 职责 | 响应 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/auth/github/login` | 生成随机 CSRF `state` 存入 10 分钟签名 Cookie，302 跳转 GitHub 授权页（支持白名单 `?redirect=...`） | `302 Found` |
| `GET` | `/api/v1/auth/github/callback` | 校验 `state`、换取 `access_token`、拉取 `/user`（及 `/user/emails` 隐藏邮箱）、Upsert `oauth_accounts`、创建 `tbl_user_session`、签发 HS256 JWT Cookie 并跳回前端 | `302 Found`（成功跳 `/console` 或 `<redirect>#token=<jwt>`；失败跳 `<redirect>?error=...` 或 `/login?error=...`） |
| `GET` | `/api/v1/auth/me` | 校验 Cookie 或 `Authorization: Bearer <jwt>` 以及服务端会话未吊销，返回当前用户基础信息 | `200 JSON` / `401 Unauthorized` |
| `POST` | `/api/v1/auth/logout` | 凭据有效时尝试吊销服务端会话，并清理认证 Cookie。无凭据时也返回成功 | `200 {"ok":true}` |

`/api/v1/auth/me` 成功响应示例：

```json
{
  "id": 1,
  "github_id": 10086,
  "username": "octocat",
  "name": "The Octocat",
  "email": "octocat@airdb.com",
  "avatar_url": "https://avatars.githubusercontent.com/u/10086"
}
```

当前后端未注册 `POST /api/v1/auth/exchange`。

## 2. 主机基础设施接口（`/apis/infra/v1`）

| 方法 | 路径 | 职责 |
| --- | --- | --- |
| `POST` | `/apis/infra/v1/host/heartbeat` | 上报宿主机心跳与系统资产（`ip` 必填，返回 `{}`） |
| `GET` / `POST` | `/apis/infra/v1/motd/{hostname}` | 记录主机 MOTD 访问记录 |
| `GET` / `POST` | `/apis/infra/v1/linux/{hostname}` | 记录 Linux 主机访问（支持 `?action=login`） |
| `GET` | `/apis/infra/v1/linux/count` | 统计主机访问总数 |

```bash
curl -X POST https://aid.run/apis/infra/v1/host/heartbeat \
  -H 'Content-Type: application/json' \
  -d '{"ip":"203.0.113.10","hostname":"web-01","arch":"arm64","os":"linux","environment":"production"}'
```

## 3. 安全风控接口（`/apis/v1/sgw/sec`）

| 方法 | 路径 | 职责 |
| --- | --- | --- |
| `POST` | `/apis/v1/sgw/sec/check` | 上报客户端请求指纹（`user_agent` 必填，支持 `fingerprint_ja3`、`fingerprint_h2`、`client_ip`、`method`、`url`、`request_id`） |
| `GET` | `/apis/v1/sgw/sec/check` | 安全服务健康检查（返回 `ok`） |
| `GET` | `/internal/security/check` | 内部安全健康检查 |

## 4. 服务网关接口（`/apis/v1/sgw`）

| 方法 | 路径 | 职责 |
| --- | --- | --- |
| `GET` | `/apis/v1/sgw/domain` | 查询网关域名列表 |
| `GET` | `/apis/v1/sgw/dns` | 兼容路由，当前返回域名列表 |
| `GET` | `/apis/v1/sgw/cert` | 兼容路由，当前返回域名列表 |
| `GET` | `/apis/v1/sgw/alb` | 兼容路由，当前返回域名列表 |

## 5. API 网关、AI 代理与情报库（`/v1`）

| 分组 | 路径 | 职责 |
| --- | --- | --- |
| **OpenAI 代理** | `POST /v1/openai/{upstream_path}` | 使用传入的 Bearer 凭据转发至 OpenAI 兼容上游（如 `/v1/openai/v1/chat/completions`） |
| **用户与 SSH 公钥** | `GET /v1/user/list`、`GET /v1/user/keys`、`GET /v1/user/key/list` | 用户列表、聚合 GitHub SSH 公钥、API Key 管理 |
| **敏感词库** | `GET /v1/sensitive/list`、`POST /v1/sensitive/create` | 查询与新增敏感词条 |
| **IP 数据中心/客户端** | `GET /v1/ipdb/datacenter/list`、`POST /v1/ipdb/datacenter/create`<br/>`GET /v1/ipdb/clientip/list`、`POST /v1/ipdb/clientip/create` | 数据中心网段与客户端 IP 情报录入与查询 |

## 6. 企业档案接口（`/apis/v1/company`）

| 方法 | 路径 | 职责 |
| --- | --- | --- |
| `GET` | `/apis/v1/company/` | 查询企业档案列表 |
| `POST` | `/apis/v1/company/create` | 创建企业档案（校验 `name`、`uen`、`website`、`status` 等） |
| `POST` | `/apis/company/profile/sg-business:upload` | 严格 JSON 校验并入库新加坡企业商业数据 |

## 7. 系统基础与诊断接口（`/` & `/internal`）

| 方法 | 路径 | 职责 |
| --- | --- | --- |
| `GET` | `/healthz` | 控制面存活探针（`200 ok`） |
| `GET` | `/json`、`/{ip}/json` | 查询请求方或指定 IPv4/IPv6 的地理归属信息 |
| `GET` / `POST` | `/echo` | 回显请求头与客户端元信息 |
| `GET` | `/info` | 回显请求头与客户端元信息 |
| `GET` | `/help`、`/apis` | 列出已注册路由信息 |
| `POST` / `GET` | `/upload`、`/downloads/{filename}` | 文件上传与下载 |
| `GET` | `/internal/metrics` | 当前返回 `ok`，尚未接入 Prometheus 指标 |
| `GET` | `/internal/debug/pprof/*` | Go pprof 性能剖析，访问范围由部署侧控制 |
