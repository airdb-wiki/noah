---
title: GitHub OAuth 与会话鉴权
description: GitHub OAuth2 登录授权、隐藏邮箱回退、跨站回调、会话校验与服务端吊销完整交互时序
---

Noah 的用户身份鉴权基于 **GitHub OAuth 2.0 授权码模式 + HS256 JWT + 服务端会话表（`tbl_user_session`）**。当前后端支持 Cookie 会话和跨站（`airdb.com` ↔ `aid.run`）片段回传。前端预留了 `?ticket` 分支，当前后端未注册 `POST /api/v1/auth/exchange`，联调请使用已实现的回调方式。

## 1. GitHub OAuth 登录与回调时序图

```mermaid title="GitHub OAuth 2.0 登录完整交互时序"
sequenceDiagram
    actor User as 浏览器用户
    participant Web as noah-web<br/>(airdb.com / localhost)
    participant API as noah 后端<br/>(https://aid.run)
    participant GH as GitHub OAuth & API
    participant DB as PostgreSQL / MySQL

    User->>Web: 点击「使用 GitHub 登录」
    Web->>API: GET /api/v1/auth/github/login?redirect=.../noah-web/auth/callback
    API->>API: 1. 校验 GITHUB_CLIENT_ID / REDIRECT_URI / SESSION_SECRET
    API->>API: 2. 校验 redirect 白名单（FRONTEND_BASE_URL 同源或 localhost）
    API->>API: 3. 生成 32B 随机 state，签发 10 分钟 HttpOnly Cookie (noah_oauth_state)
    API-->>User: 302 跳转 https://github.com/login/oauth/authorize<br/>(scope=read:user user:email, state=nonce)

    User->>GH: 确认授权
    GH-->>User: 302 回调 https://aid.run/api/v1/auth/github/callback?code=...&state=...
    User->>API: 携带 code、state 与 noah_oauth_state Cookie 请求回调

    API->>API: 4. 立即清理 noah_oauth_state（一次性使用）并常量时间验签 + 校验 state & 过期时间
    API->>GH: POST https://github.com/login/oauth/access_token (code + client_secret)
    GH-->>API: 返回 access_token
    API->>GH: GET https://api.github.com/user (Bearer access_token)
    GH-->>API: 返回 id / login / name / email / avatar_url

    opt GitHub 隐藏邮箱（email 为空）
        API->>GH: GET https://api.github.com/user/emails
        GH-->>API: 返回邮箱列表，按 primary+verified > verified > primary 选取
    end

    API->>DB: Upsert oauth_accounts（按 github_id 唯一索引更新或创建）
    DB-->>API: 返回 account.ID
    API->>DB: Insert tbl_user_session（随机 jti、user_id、issued_at、expired_at）
    API->>API: 使用 SESSION_SECRET 签发 HS256 JWT（含 jti / sub / github_id / username / exp）

    alt 携带合法 redirect 参数（如 /noah-web/auth/callback）
        API-->>User: Set-Cookie: noah_session + 302 跳回 <redirect>#token=<jwt>
        User->>Web: 加载 /noah-web/auth/callback#token=<jwt>
        Web->>Web: 将 token 存入 localStorage 并 history.replaceState 清理 URL
        Web-->>User: 自动跳转 /noah-web/console
    else 未传 redirect 参数（同源默认模式）
        API-->>User: Set-Cookie: noah_session + 302 跳回 <FRONTEND_BASE_URL>/console
    end
```

## 2. 会话校验（`/me`）与服务端吊销（`/logout`）时序图

```mermaid title="GET /api/v1/auth/me 与 POST /api/v1/auth/logout 交互时序"
sequenceDiagram
    participant Web as noah-web (HeaderUserMenu)
    participant API as noah 后端 (/api/v1/auth)
    participant DB as PostgreSQL / MySQL

    Note over Web,DB: 一、页面加载校验当前登录态
    Web->>API: GET /api/v1/auth/me<br/>(Cookie: noah_session 或 Authorization: Bearer JWT)
    API->>API: 1. 验签 HS256 JWT（校验 alg=HS256、HMAC 签名、exp 未过期）
    API->>DB: 2. 按 jti 查询 tbl_user_session
    alt 会话不存在 / revoked_at 非空 / 已过期 / user_id 不匹配
        API-->>Web: 401 {"error":"unauthorized"}
        Web->>Web: 清理 localStorage 并展示「登录」按钮
    else 会话有效
        API->>DB: 3. 按 user_id 查询 oauth_accounts 获取最新资料
        DB-->>API: 返回 account
        API-->>Web: 200 {id, github_id, username, name, email, avatar_url}
        Web->>Web: 右上角渲染头像 + @username
    end

    Note over Web,DB: 二、用户点击「退出登录」
    Web->>Web: 清理 localStorage 中的 noah_auth_token
    Web->>API: POST /api/v1/auth/logout (Cookie / Bearer JWT)
    API->>API: 验签提取 jti
    API->>DB: UPDATE tbl_user_session SET revoked_at = now WHERE session = jti
    API-->>Web: Set-Cookie: noah_session (MaxAge=-1) + 200 {"ok":true}
    Web->>Web: 跳转 /noah-web/login
```

## 3. 错误回调映射

当 `/api/v1/auth/github/callback` 在任一阶段失败时，不会返回裸 500 页面，而是 302 跳回前端错误页（若存在合法 `redirect` 则跳回 `<redirect>?error=<code>`，否则跳回 `<FRONTEND_BASE_URL>/login?error=<code>`）：

| 错误码 (`error`) | 触发原因 |
| --- | --- |
| `access_denied`（或其他 GitHub 错误码） | 用户在 GitHub 授权页点击取消或拒绝授权 |
| `oauth_not_configured` | 后端缺失 `GITHUB_CLIENT_ID`、`GITHUB_CLIENT_SECRET`、`GITHUB_REDIRECT_URI` 或 `SESSION_SECRET` |
| `invalid_state` | `noah_oauth_state` Cookie 缺失、签名被篡改、超时（>10 分钟）或与 URL `state` 不匹配 |
| `missing_code` | GitHub 回调 URL 缺少 `code` 参数 |
| `token_exchange_failed` | 向 GitHub `POST /login/oauth/access_token` 换取令牌失败 |
| `github_user_fetch_failed` | 请求 `https://api.github.com/user` 失败或返回无效用户 |
| `user_persist_failed` | 写入 `oauth_accounts` 数据库失败 |
| `session_create_failed` | 写入 `tbl_user_session` 或签发 JWT 失败 |

## 4. 安全防护设计清单

| 威胁类型 | 防护措施 |
| --- | --- |
| **OAuth CSRF / 登录劫持** | 32 字节 `crypto/rand` 随机 `state` + HMAC 签名短时 `HttpOnly; SameSite=Lax` Cookie + `subtle.ConstantTimeCompare` 校验，回调后立即销毁 |
| **开放重定向（Open Redirect）** | `validateFrontendRedirect` 仅放行与 `FRONTEND_BASE_URL` 同源的地址及本地 `localhost` / `127.0.0.1`，拒绝任何第三方域名与带 `userinfo` 的 URL |
| **JWT 算法降级攻击** | `verifySessionJWT` 严格解析 Header 并强制要求 `alg == "HS256"`，使用 `hmac.Equal` 常量时间比对签名 |
| **Token 泄露无法即时失效** | 采用「JWT + 服务端 `tbl_user_session`」混合模式，登出时写入 `revoked_at`，即使已签发的 JWT 未过期也会在 `/me` 被立即拒绝 |
| **Access Log 泄露 Token** | 跨站回传使用 URL Fragment `#token=...`（浏览器不会将 `#` 后内容发往服务端），且 `AuthCallback.tsx` 读取后立刻 `history.replaceState` 抹除 |
| **缓存泄露用户态** | 所有鉴权接口统一返回 `Cache-Control: no-store` |
