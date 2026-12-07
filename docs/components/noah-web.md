---
title: 控制面前端 (noah-web)
description: Astro + React 19 + Tailwind CSS v4 静态控制面架构、页面路由与双模鉴权客户端
---

`noah-web` 是 Noah 的前后端分离控制台 Web UI，部署于 `https://airdb.com/noah-web`，采用 **Astro 静态生成（SSG） + React Islands 交互岛** 架构，兼顾极速首屏加载与丰富的控制台交互体验。

## 前端组件与数据流架构

```mermaid title="noah-web 架构与鉴权数据流"
flowchart TB
    subgraph Layouts["页面布局层（Astro SSG）"]
        SITE["SiteLayout.astro<br/>首页 / 文档页"]
        CONSOLE["ConsoleLayout.astro<br/>控制台侧边栏 + 顶部导航"]
        AUTH["AuthLayout.astro<br/>登录 / 注册 / 回调页"]
    end

    subgraph Islands["React 交互岛（client:load）"]
        HDR["HeaderUserMenu.tsx<br/>右上角 @username + 头像 + 下拉菜单"]
        WS["WorkspaceSwitcher.tsx<br/>工作区切换器"]
        CMD["CommandPalette.tsx<br/>全局快捷命令面板"]
        FORM["AuthForm.tsx<br/>GitHub OAuth 登录入口"]
        CB["AuthCallback.tsx<br/>/auth/callback 凭证接收页"]
        SVC["ServiceListPanel / ServiceDetailTabs<br/>TrafficChart"]
    end

    subgraph ClientLib["API & 鉴权适配层（src/lib/api.ts）"]
        LOGIN_URL["getGithubLoginUrl()<br/>拼接 ?redirect=.../auth/callback"]
        TOKEN["localStorage<br/>noah_auth_token"]
        FETCH["fetchCurrentUser() / apiRequest()<br/>同时附带 Bearer + credentials:include"]
        LOGOUT["logoutSession()<br/>清理本地 Token + POST /auth/logout"]
    end

    BACKEND["Noah Backend<br/>https://aid.run/api/v1"]

    SITE --> HDR & CMD
    CONSOLE --> HDR & WS & CMD & SVC
    AUTH --> FORM & CB

    FORM --> LOGIN_URL
    CB -->|"读取 #token 并清理 URL"| TOKEN
    HDR --> FETCH & LOGOUT
    FETCH --> TOKEN
    FETCH & LOGOUT -->|"HTTPS CORS"| BACKEND
```

## 路由与页面结构

所有页面通过 `src/lib/url.ts` 中的 `withBase()` 统一适配 `/noah-web` 子路径前缀：

| 路由路径 | 布局 | 职责 |
| --- | --- | --- |
| `/noah-web/` | `SiteLayout` | 控制面产品概览与入口引导 |
| `/noah-web/console` | `ConsoleLayout` | 使用模拟数据展示总览、流量趋势与最近活动 |
| `/noah-web/console/services` | `ConsoleLayout` | 支持筛选和新建演示服务。新增项只保存在当前页面，详情链接指向示例服务 |
| `/noah-web/console/services/[id]` | `ConsoleLayout` | 按示例服务 ID 静态生成，展示示例配置、环境变量、节点和日志 |
| `/noah-web/docs` | `SiteLayout` | 快速接入与鉴权说明 |
| `/noah-web/login`、`/noah-web/register` | `AuthLayout` | 提供 GitHub OAuth 入口。邮箱表单只演示提交和跳转 |
| `/noah-web/auth/callback` | `AuthLayout` | 处理 `#token` 和 Cookie 会话。客户端支持 `?ticket`，当前后端未注册换票接口 |

## 关键组件设计

### 1. 右上角账号组件（`HeaderUserMenu.tsx`）
- 统一挂载在 `ConsoleLayout.astro` 与 `SiteLayout.astro` 顶部导航栏最右侧，桌面端与移动端均可直接查看登录态。
- **未登录态**：控制台显示 `GitHub 登录` 按钮，官网/文档页显示 `登录` 入口。
- **已登录态**：显示 GitHub 头像与 `@<username>`；点击展开下拉菜单，呈现昵称、`@username`、邮箱、GitHub 主页外链以及「退出登录」操作（支持 `Esc` 与点击外部关闭）。

### 2. 前后端分离适配层（`src/lib/api.ts`）
- 默认指向 `PUBLIC_API_BASE_URL || 'https://aid.run/api/v1'`。
- **字段标准化（`normalizeUser`）**：兼容后端直接返回 `{ id, github_id, username, name, email, avatar_url }` 以及 `{ data: ... }` / `{ user: ... }` 包装格式，统一映射为前端 `AuthUser`。
- **双模凭据兼容**：
  - `fetchCurrentUser()` 与 `apiRequest()` 同时携带 `credentials: 'include'` 与 `Authorization: Bearer <token>`（若本地已存 Token）。
  - `fetchCurrentUser()` 收到 `401 Unauthorized` 时清理本地 Token。`apiRequest()` 在收到非成功状态码时抛出错误。
- **安全清理地址栏**：`AuthCallback.tsx` 读取 `#token=...` 存入 `localStorage` 后，立即执行 `window.history.replaceState()` 从浏览器历史记录和地址栏移除敏感片段。
