---
title: 宿主机代理 (noah-agent)
description: 部署在 Linux 宿主机上的轻量级 Agent 职责、上报协议与向后兼容设计规范
---

`noah-agent` 是运行在各类 Linux 宿主机（云服务器、边缘节点、容器宿主机）上的轻量级守护进程，负责将节点状态与主机事件主动上报给 Noah 控制面，并接收控制面下发的轻量配置更新。

## Agent 与控制面交互架构

```mermaid title="noah-agent 运行与上报模型"
flowchart LR
    subgraph Host["Linux 宿主机"]
        SYS["操作系统内核 / 网络接口<br/>OS · Kernel · Arch · IP · Hostname"]
        PAM["SSH / PAM / MOTD 钩子<br/>登录与访问事件"]
        subgraph Agent["noah-agent 进程"]
            COL["资产采集器<br/>Collector"]
            TMR["定时心跳调度器<br/>Heartbeat Ticker"]
            SND["HTTPS 上报客户端<br/>重试 & 退避"]
            CFG_A["本地配置热应用<br/>(规划：config_updates)"]
        end
    end

    subgraph Control["Noah 控制面（https://aid.run）"]
        HB["POST /apis/infra/v1/host/heartbeat"]
        MOTD["GET/POST /apis/infra/v1/motd/{hostname}<br/>/apis/infra/v1/linux/{hostname}"]
        KEYS["GET /v1/user/keys<br/>GitHub SSH 公钥同步"]
    end

    SYS --> COL --> TMR --> SND
    PAM --> SND
    SND -->|"HeartbeatRequest (JSON)"| HB
    SND -->|"Visit Record"| MOTD
    HB -.->|"HeartbeatResponse (config_updates)"| CFG_A
    Agent -.->|"按需同步授权公钥"| KEYS
```

## 核心能力边界

| 能力模块 | 对接后端接口 | Proto 定义 | 当前状态 |
| --- | --- | --- | --- |
| **主机心跳与资产上报** | `POST /apis/infra/v1/host/heartbeat` | `infra/v1/host_heartbeat.proto` | 已上线（落库 `InfraHostHeartbeat`） |
| **MOTD / 登录访问审计** | `GET/POST /apis/infra/v1/motd/{hostname}`<br/>`GET/POST /apis/infra/v1/linux/{hostname}` | `infra/v1/motd.proto` | 已上线（落库 `InfraLinuxMotd`） |
| **SSH 公钥拉取** | `GET /v1/user/keys` | `user/v1/profile.proto` | 已上线（聚合用户 GitHub 公钥） |
| **控制面动态配置下发** | `HeartbeatResponse.config_updates` | `infra/v1/host_heartbeat.proto` | 协议字段已预留，待服务端下发策略实现 |

## 心跳上报字段规范（`infra.v1.HeartbeatRequest`）

```json
{
  "ip": "203.0.113.10",
  "hostname": "web-01",
  "arch": "arm64",
  "os": "linux",
  "kernel": "6.8.0",
  "system_info": "Ubuntu 24.04 LTS",
  "environment": "production"
}
```

- `ip` 为必填字段（由 `buf.validate` 约束 `min_len = 1`）。
- 业务字段直接放在顶层 JSON Body，无需包装在历史保留的 `payload` 字段内。

## 工程约束与协议治理要求

1. **零服务端依赖**：`noah-agent` 绝不直接 `import noah` 控制面主仓（避免拉入 GORM、数据库驱动和服务端中间件），而是直接依赖发布在 `buf.build/airdb/noah` 的 Go Generated SDK。
2. **严格的向后兼容**：宿主机上的 `noah-agent` 往往分布在不同机房、升级周期长于控制面，因此控制面协议演进必须通过 `buf breaking --against buf.build/airdb/noah` 校验——只允许新增可选字段，禁止复用字段编号、修改字段类型或删除存量字段。
3. **容错与退避**：控制面短暂不可达时，Agent 本地需采用指数退避重试与超时控制，不得阻塞宿主机正常 SSH 登录（特别是 PAM/MOTD 触发场景）。
