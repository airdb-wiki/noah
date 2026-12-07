# Noah Docs

Noah 是 AIRDB 的物联网设备、集群及相关基础设施管理中心。本仓库仅维护纯 Markdown 文档，在线站点由共享文档引擎 [`airdb-wiki.github.io`](https://github.com/airdb-wiki/airdb-wiki.github.io) 自动构建并发布至 <https://airdb.wiki/noah/>。

## 本地预览与构建

在主站引擎目录执行：

```bash
cd /opt/src/github.com/airdb-wiki/airdb-wiki.github.io

# 本地实时预览
make subsite-dev SOURCE=../noah

# 构建并校验全站内链
make subsite-build SOURCE=../noah
```

MIT Licensed | Copyright © airdb.team
