---
title: 运行时与启动框架
description: Cobra CLI 入口、Viper 配置初始化、Uber Fx 依赖装配与 HTTP 请求处理链路
---

Noah 控制面基于 **Cobra + Viper + Uber Fx + Chi + GORM** 构建，启动过程高度声明式，所有模块依赖关系在启动阶段即完成校验，避免运行时空指针。

## 进程启动与依赖装配时序

```mermaid title="Noah 启动与 Fx 依赖装配时序图"
sequenceDiagram
    participant CLI as cmd/noah/main.go
    participant Cobra as cmd/root.go & run.go
    participant Cfg as pkg/configkit
    participant Fx as Uber Fx Container
    participant DB as internal/dbmod
    participant App as apps/*/data (Migrate & Repos)
    participant Router as internal/bootstrap (Chi Mux)
    participant HTTP as http.Server

    CLI->>Cobra: Execute() 解析 -c config 与 -a app
    Cobra->>Cfg: OnInitialize -> configkit.Init()
    Cfg->>Cfg: 读取 YAML 并叠加环境变量 (ResolveAuthConfig)
    Cobra->>Fx: fx.New(bootstrap.FxOptions(), apps.FxOptions()...)
    Fx->>DB: Provide(dbmod.NewConn) 建立数据库连接
    Fx->>App: Provide(各业务域 *Repo)
    Fx->>Router: Provide(NewMux, New Server)
    Fx->>App: Invoke(data.Migrate) 执行 GORM AutoMigrate
    Fx->>Router: Invoke(各业务域 handlers.Register) 注册全部路由
    Fx->>HTTP: Lifecycle OnStart -> go deps.Server.Start()
    Note over HTTP: 监听 GlobalConfig.Addr（默认 :8000 / :8080）
    Note over Fx,HTTP: 收到 SIGINT/SIGTERM -> OnStop 优雅 Shutdown
```

## 模块按需加载机制

在 `cmd/run.go` 中，命令行参数 `-a` / `--app` 控制本次进程初始化哪些领域模块（默认为 `all`）：

```bash
# 启动全量控制面（生产默认）
noah run -c configs/config.yaml

# 仅启动指定业务域
noah run -a user -c configs/config.yaml
noah run -a apigw -c configs/config.yaml
noah run -a sgw -c configs/config.yaml
```

当前 `all` 模式自动装配的领域选项包括：
- `apigw.FxOptions()`
- `sgw.FxOptions()`
- `security.FxOptions()`
- `notification.FxOptions()`
- `infra.FxOptions()`
- `company.FxOptions()`
- `user.FxOptions()`

## HTTP 请求处理流水线

```mermaid title="HTTP 请求生命周期"
flowchart LR
    REQ["HTTP Request"] --> M1["chi.Logger<br/>访问日志"]
    M1 --> M2["chi.Recoverer<br/>异常恢复"]
    M2 --> M3["chi.CleanPath<br/>路径规范化"]
    M3 --> M4["cors.Handler<br/>CORS 预检与凭证头"]
    M4 --> ROUTE["Chi 路由分发"]
    ROUTE -->|"会话接口"| AUTH["AuthHandler<br/>校验或注销会话"]
    AUTH --> RESP
    ROUTE -->|"使用 Protobuf 校验的业务接口"| VAL["JSON 反序列化 &<br/>protovalidate 校验"]
    VAL --> REPO["Domain Repo<br/>(GORM WithContext)"]
    REPO --> DB[("PostgreSQL / MySQL")]
    REPO --> RESP["JSON / 302 / Text<br/>HTTP Response"]
```

当前会话校验由 `AuthHandler` 处理。全局 Chi 路由未挂载统一的会话鉴权中间件。各业务接口的访问要求见[HTTP API 接口总览](/noah/protocols/api-reference/)。

### 工程实现细节

1. **JSON 响应与 Content-Type 防护**
   - 全局中间件 `bootstrap.NewMux()` 注册了 `render.SetContentType(render.ContentTypeHTML)` 以兼容旧文本路由；新增的 JSON 接口（如 `/api/v1/auth/*`）统一通过显式 `writeJSON()` 设置 `Content-Type: application/json; charset=utf-8` 与 `Cache-Control: no-store`，避免被浏览器或代理误解析或缓存敏感会话数据。
2. **输入校验体系**
   - 结合 `buf.build/go/protovalidate` 与 Protobuf 校验规则（如 `host_heartbeat.proto` 中 `ip` 必填、`sec_check.proto` 中 `user_agent` 必填），在进入持久层前拦截非法请求。
   - 如 `apps/company/handlers/upload.go` 使用 Go 标准库 `encoding/json/v2` 进行严格解析，拒绝重复键、非法 UTF-8、尾随脏数据。
3. **可测试性设计**
   - 新增的 `AuthHandler` 通过轻量内部接口（`oauthAccountStore`、`userSessionStore`）、可注入时钟（`now func() time.Time`）和可注入 `http.Client` 解耦数据库与 GitHub 网络依赖，支持纯内存、无套接字的 `-race` 单元测试。
