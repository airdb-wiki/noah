---
title: 项目定位与生态全景
description: Noah 物联网设备与集群管理中心的项目定位、设计目标与组件协作
---

**Noah** 是 AIRDB 的统一管理中心，面向物联网设备、集群及相关基础设施。本文介绍管理中心的控制面、核心组件及其交互。

## 组件与协议协作

当前协议源文件位于 `airdb/noah` 的 `apis/` 目录，Go 后端使用仓内生成的 `noah/gen/go`。独立协议仓、BSR SDK 消费及前端类型生成见[协议治理规划](/noah/protocols/overview/)。

```mermaid title="Noah 组件与协议依赖"
flowchart LR
    subgraph Contract["契约中心（SSOT）"]
        PROTO["airdb/noah/apis<br/>Protobuf + Buf"]
    end

    subgraph Runtime["核心运行系统"]
        BE["noah（Go 后端控制面）<br/>https://aid.run<br/>Chi + Uber Fx + GORM"]
        FE["noah-web（Astro + React）<br/>https://airdb.com/noah-web<br/>控制面 Web UI"]
        AG["noah-agent（宿主机代理）<br/>Linux Host Daemon<br/>心跳 / MOTD / 指标采集"]
    end

    PROTO -->|"仓内生成 noah/gen/go"| BE

    FE -->|"HTTPS + Bearer JWT / Cookie<br/>OAuth 与会话接口"| BE
    AG -->|"HTTPS POST<br/>心跳 & 访问日志上报"| BE
```

| 仓库 / 模块 | 技术栈 | 核心职责 | 部署形态 |
| --- | --- | --- | --- |
| **`airdb/noah`** | Go 1.27、Chi v5、Uber Fx、GORM、Viper、Cobra | 统一后端控制面 API、业务域数据持久化、OAuth 鉴权与会话管理、AI 代理 | Fly.io 容器（`https://aid.run`） / Docker Compose |
| **`airdb/noah-web`** | Astro、React 19、Tailwind CSS v4、TypeScript | 控制面演示、服务实例预览、GitHub OAuth 登录与账号状态管理 | 静态站点（`https://airdb.com/noah-web`） |
| **`airdb/noah-agent`** | Go（轻量常驻进程） | 运行在目标 Linux 宿主机，定时上报节点心跳、系统资产信息与 MOTD 登录事件 | Linux systemd / 二进制守护进程 |
| **`airdb/noah/apis`** | Protobuf v3、Buf v2、protovalidate、OpenAPI v2 | API 契约、请求校验规则与 Swagger 生成 | 随后端源码维护，独立发布与 SDK 接入见协议治理规划 |

## 核心设计目标

1. **模块化单体，平滑演进微服务**
   - 后端将业务按领域拆分在 `apps/<domain>/` 目录下，每个领域自带独立的 `fx.go`、`data/schema`、`data/repos`、`data/migrate.go` 与 `handlers/`（或 `controllers/`）。
   - 通过 CLI 参数 `noah run -a <app|all>`，既可以单进程低成本部署全量控制面（`all`），也可以按需只启动单个领域服务（如 `apigw`、`sgw`、`user`、`notification`）。
2. **契约优先与多端解耦**
   - 所有对外能力通过 `apis/<domain>/v1/*.proto` 定义结构与校验规则（`buf.validate`），同时生成 Go 结构与合并版 `output/apis.swagger.yaml`。
   - 特别保障对 `noah-agent` 的向后兼容：宿主机 Agent 升级周期长于服务端，因此协议演进遵循严格的非破坏性变更原则。
3. **前后端分离与跨站无感鉴权**
   - 前端静态部署在 `airdb.com/noah-web`，后端 API 部署在 `aid.run`。
   - 鉴权层同时兼容 **HttpOnly Cookie（同源/同站优先）** 与 **URL Fragment `#token` + `Authorization: Bearer`（跨站防第三方 Cookie 拦截）**，并在服务端维护 `tbl_user_session` 支持即时吊销。
4. **基础设施可插拔**
   - 数据库层通过 `xo/dburl` 自动识别 PostgreSQL 与 MySQL 驱动，零业务代码改动即可切换底层存储。
   - 配置层遵循「环境变量 > YAML 配置文件 > 安全默认值」的 12-Factor 优先级，适配本地开发与 Fly.io / 容器云 Secrets 管理。
