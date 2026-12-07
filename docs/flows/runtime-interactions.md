---
title: 业务链路交互图
description: 主机心跳上报、安全风控请求采集、OpenAI 代理转发与企业档案上传等核心业务交互时序
---

除用户认证外，Noah 控制面主要承接四大高频业务链路：宿主机心跳与 MOTD 上报、边缘安全请求采集、AI/IP 网关代理以及企业档案导入。

## 1. 宿主机心跳与 MOTD 上报链路

```mermaid title="noah-agent 主机心跳与 SSH MOTD 上报时序"
sequenceDiagram
    participant Agent as noah-agent (Linux 宿主机)
    participant API as noah /apis/infra/v1/*
    participant Val as protovalidate
    participant DB as PostgreSQL / MySQL

    loop 每隔固定心跳周期
        Agent->>Agent: 采集 IP / Hostname / Arch / OS / Kernel / Environment
        Agent->>API: POST /apis/infra/v1/host/heartbeat (JSON)
        API->>Val: 校验 HeartbeatRequest（ip 必填）
        alt 校验失败
            API-->>Agent: 400 / 错误响应
        else 校验通过
            API->>DB: Insert infra_host_heartbeat
            API-->>Agent: 200 {}（后续扩展 config_updates 下发）
        end
    end

    Note over Agent,DB: SSH 登录触发 MOTD 采集
    Agent->>API: GET/POST /apis/infra/v1/motd/{hostname}?action=login
    API->>DB: Insert infra_linux_motd
    API-->>Agent: 200 "record visit success"
```

## 2. 边缘安全请求采集链路

```mermaid title="边缘网关安全指纹上报时序"
sequenceDiagram
    participant Client as 终端访客
    participant Edge as 边缘网关 / WAF
    participant Sec as noah /apis/v1/sgw/sec/check
    participant Val as protovalidate
    participant DB as PostgreSQL / MySQL

    Client->>Edge: 发起 HTTP/HTTPS 请求
    Edge->>Edge: 提取 JA3 / H2 指纹、Client IP、User-Agent、Headers
    Edge->>Sec: POST /apis/v1/sgw/sec/check (SecCheckRequest JSON)
    Sec->>Val: 校验 user_agent 必填
    Sec->>DB: Insert security_check_request
    Sec-->>Edge: 200 "record success"（Phase 2 升级实时 allow/block 决策）
    Edge-->>Client: 返回上游业务响应
```

## 3. OpenAI 代理与 IP 地理查询链路

```mermaid title="AI 代理转发与离线 IP 地理查询链路"
flowchart LR
    CALLER["客户端 / 应用"]

    subgraph APIGW["apps/apigw & apps/default"]
        OAI["POST /v1/openai/{upstream_path}"]
        IPQ["GET /{ip}/json 或 GET /json"]
        SENS["POST /v1/sensitive/create"]
    end

    UP["OpenAI 兼容上游<br/>/v1/chat/completions 等"]
    IPIP[("本地 IPIP 库<br/>IPv4 / IPv6")]
    DB[("PostgreSQL / MySQL")]

    CALLER -->|"Authorization: Bearer + 原始 JSON"| OAI -->|"透传转发"| UP
    CALLER --> IPQ -->|"pkg/ipkit 内存查询"| IPIP
    CALLER --> SENS --> DB
```

## 4. 企业商业数据严格校验上传链路

`POST /apis/company/profile/sg-business:upload` 采用严格 JSON 校验策略（`encoding/json/v2`），防止脏数据污染企业库：

```mermaid title="企业档案 JSON 严格上传校验流程"
flowchart LR
    REQ["POST /apis/company/profile/sg-business:upload"] --> P1{"合法 UTF-8 &<br/>无重复字段 &<br/>无尾随数据?"}
    P1 -- "否" --> E400["400 Bad Request<br/>拒绝落库"]
    P1 -- "是" --> P2{"data 字段非空<br/>且非 null?"}
    P2 -- "否" --> E400
    P2 -- "是" --> SAVE["CompanyUploadRepo.Create()<br/>写入数据库"]
    SAVE --> OK["200 OK"]
```
