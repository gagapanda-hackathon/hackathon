# hackathon

当前整合源码在 [jiangshan-map](jiangshan-map/)。本次同时提供公开版和本地学术版；两者共用对比、实验和导师，本地版另含用户提供的受限郡州府图层，禁止公开分发。

在 `D:\C\hack\hackathon-main\jiangshan-map` 启动：

```powershell
# 公开版：http://127.0.0.1:8787/
node server/ai/tutor_gateway.cjs --serve-static
# 本地学术版：http://127.0.0.1:8788/（另一个终端）
node _academic/server/ai/tutor_gateway.cjs --serve-static
```

见 [双版本整合说明](jiangshan-map/docs/2.0-dual-distribution.md) 和 [运行说明](jiangshan-map/docs/2.0-runbook.md)。旧 `_site` 为上次验收快照，新公开产物在 `_site-public`，学术产物在 `_academic`；嵌套 `hackathon-main/` 为原始输入，不是开发目录。未进行 Git 提交、推送或线上部署。

已有硬件资料仍保留于 [硬件交接](docs/hardware/README.md)，本次未修改接线或固件。
