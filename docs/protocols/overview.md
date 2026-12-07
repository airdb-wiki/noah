---
title: Protobuf / Buf 与 BSR 治理
description: Noah 契约优先（Contract-First）协议体系、目录组织规范与 Buf Schema Registry（BSR）三端协作方案
---

当前协议定义维护在 `airdb/noah/apis`。后端从该目录生成并导入仓内的 `noah/gen/go`，Swagger 同步生成到 `output/apis.swagger.yaml`。Buf 模块已命名为 `buf.build/airdb/noah`。

## BSR 发布与多端接入规划

下图描述目标流程，包括 CI 兼容性检查、BSR 发布和各端接入。

```mermaid title="Buf Schema Registry (buf.build/airdb/noah) 契约治理流"
flowchart TB
    DEV["开发者修改 .proto 协议"] --> PR["GitHub Pull Request"]

    subgraph CI["协议 CI 质量门禁"]
        FMT["buf format --diff"]
        LINT["buf lint"]
        BRK["buf breaking<br/>--against buf.build/airdb/noah"]
    end

    PR --> FMT --> LINT --> BRK
    BRK -->|"合入 main"| PUSH["buf push<br/>发布新版本快照"]
    PUSH --> BSR["BSR 模块<br/>buf.build/airdb/noah"]

    BSR -->|"Go Proxy 按需编译<br/>go get buf.build/gen/go/..."| GO_BE["noah（服务端）"]
    BSR -->|"Go Proxy 按需编译<br/>零服务端依赖"| GO_AG["noah-agent（宿主机代理）"]
    PUSH -->|"protoc-gen-openapiv2"| OAS["output/apis.swagger.yaml<br/>OpenAPI / Swagger 2.0"]
    OAS -->|"openapi-typescript / Swagger UI"| WEB["noah-web（前端控制台）"]
```

## 协议模块依赖与目录组织

`apis/buf.yaml` 声明模块名称为 `buf.build/airdb/noah`，并依赖 3 个标准外部 BSR 模块：
- `buf.build/bufbuild/protovalidate`：字段级校验规则（如必填、长度、格式约束）
- `buf.build/googleapis/googleapis`：`google.api.http` REST 路径绑定与 `field_behavior` 标注
- `buf.build/grpc-ecosystem/grpc-gateway`：`protoc-gen-openapiv2` OpenAPI/Swagger 注释与示例生成

所有 `.proto` 文件按**业务资源域**组织（同一资源的读、写、更新、删除放在同一 proto 文件与 service 中）：

| Proto 文件 | Package | 覆盖业务资源 |
| --- | --- | --- |
| `user/v1/auth.proto` | `user.v1` | GitHub OAuth 登录、回调、`/me`、`/logout` 与旧回调诊断 |
| `user/v1/profile.proto` | `user.v1` | 用户资料与 GitHub SSH 公钥聚合 |
| `user/v1/keys.proto` | `user.v1` | 用户 API Key 管理 |
| `infra/v1/host_heartbeat.proto` | `infra.v1` | 宿主机心跳上报与未来配置下发 |
| `infra/v1/motd.proto` | `infra.v1` | 主机 MOTD / Linux 访问记录与统计 |
| `security/v1/sec_check.proto` | `sec.v1` | 安全请求指纹上报与健康检查 |
| `sgw/v1/gateway.proto` & `service_code.proto` | `sgw.v1` / `infra.v1` | 网关域名、DNS、证书、ALB 资源 |
| `apigw/v1/openai.proto` & `sensitive.proto` | `apigw.v1` | OpenAI 代理与敏感词词库 |
| `ipinfo/v1/client_ip.proto` & `datacenter.proto` | `ipinfo.v1` | 客户端 IP 与数据中心网段 |
| `company/v1/profile.proto` | `company.v1` | 企业档案资料 |
| `system/v1/service.proto` | `system.v1` | 健康检查、回显、IP 查询、下载与基础诊断 |
| `common/v1/http.proto` | `noah.common.v1` | 通用 `TextResponse` / `ObjectResponse` / `ListResponse` 辅助响应类型 |

## 代码生成流水线（`apis/buf.gen.yaml`）

执行 `make buf`（即 `cd apis && buf generate`）会调用 4 个插件并行产出代码与文档：

| 插件 | 输出目录 | 用途 |
| --- | --- | --- |
| `protoc-gen-go` | `gen/go/` | Go Protobuf 消息结构与序列化代码 |
| `protoc-gen-go-grpc` | `gen/go/` | gRPC Client/Server Stub 定义 |
| `protoc-gen-grpc-gateway` | `gen/go/` | HTTP ↔ gRPC Gateway 映射代码 |
| `protoc-gen-openapiv2` | `output/apis.swagger.yaml` | 合并后的完整 Swagger 2.0 规范（YAML，保留 `snake_case` 字段名） |

## 契约演进规范

1. **禁止手改生成产物**：`gen/go/` 与 `output/apis.swagger.yaml` 均为自动生成产物（已被 `.gitignore` 忽略），所有修改必须从 `.proto` 源文件发起。
2. **字段命名与 JSON 风格**：直接 HTTP Handler 使用 `encoding/json` 且遵循 **`snake_case`**；POST 业务字段直接放在根 JSON 对象中，不要再包装进历史遗留的 `payload` 字段。
3. **修改必检命令**：
   ```bash
   cd apis
   buf format -w
   buf build
   buf generate
   ```
4. **发布与迁移**：独立协议仓上线并建立 BSR 基线后，在 CI 中增加 `buf breaking --against buf.build/airdb/noah`。随后逐个迁移 Go 消费方，并为前端接入基于 OpenAPI 的类型生成。
