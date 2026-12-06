# 无模型也可使用的探究导师

本次更新将联网查证与模型调用分开。未设置模型、模型报错或模型超时时，导师仍返回已有项目记录、教学解读以及实际检索到的网络摘要。网络来源失败时保留本地回答，不补造引用。

## 启动与操作

本机使用 Node.js 24。在任意终端运行，也可在资源管理器双击：

```powershell
D:\C\hack\hackathon-main\jiangshan-map\start-local.cmd
```

打开 `http://127.0.0.1:8788/`，点击“AI 导师”。如果旧服务已启动，先回到原窗口按 `Ctrl+C`，再启动并在网页按 `Ctrl+F5` 刷新。

“联网查证（无需模型）”默认开启。输入人物、作品、事件或问题，读取回答中的编号摘要；对应来源卡可打开原网页或继续探索该条目。关闭开关后只使用本地资料。查询时显示进度，完成时说明联网结果与模型状态。

可直接尝试：

1. `苏轼为什么被贬黄州？`：读取已有生平记录及相关时序。
2. `《闻官军收河南河北》中青春是什么意思？`：返回相关原句、春光释义和点拨。
3. `《念奴娇·赤壁怀古》人道是是什么意思？`：说明相传说法，地图动作分别对应 1082 年黄州赤鼻矶与 208 年赤壁之战参考点。
4. `《闻官军收河南河北》的归程是什么？`：区分诗中设想路线与已发生的行程。
5. `《念奴娇·赤壁怀古》给我一道练习题`：返回课例中的题目与提示；追问“答案”可查看解析。

2.1.0 起，完整“古诗词”面板也进入同一 8788 页面，可编辑课例、投屏、导入导出，并通过“询问导师”带入作品与年份。详见 [教学说明](poetry-classroom.md) 和 [统一入口说明](2.1-integration.md)。

## 资料与运行边界

- 本地答案来自现有地图记录、人物生平和两份教学课例，未收录的内容会显示资料不足。完全断网时不能获得新的网络知识；本地静态服务和课例文件仍需能正常加载。
- 联网使用维基百科、维基文库公开 [MediaWiki Search API](https://www.mediawiki.org/wiki/API:Search)，返回搜索摘要，不等于已读取或核验全文。摘要保留来源，教学解读保留课例原文链接；网络条目不自动生成地图动作。
- 每轮最多显示 3 条摘要，单条最多 400 字符。缓存限 64 个关键词、5 分钟，只在进程或页面内存中；失败不缓存，恢复后可重试。
- 只发送本次关键词，不发送历史对话、学习者信息、地图几何或模型密钥。不配置模型时不向模型供应商发请求。联网文本不执行脚本，也不能更改地图动作或实验数字。
- 本地学术版继续仅限本机访问，保留受限图层原许可；联网不上传这些几何文件。

## 网络与可选配置

来源必须能从本机访问。`start-local.cmd` 使用 Node 24 的 `--use-env-proxy`，遵循已有代理环境变量；没有代理配置时直接连接。它不会新建代理或修改系统网络设置。本次执行环境直连不可达，使用已有环境代理后真实检索通过；其他网络需以页面提示为准。

可手动从任意目录启动：

```powershell
node --use-env-proxy D:\C\hack\hackathon-main\jiangshan-map\_academic\server\ai\tutor_gateway.cjs --serve-static
```

服务端可设 `AI_WEB_SEARCH=0` 关闭联网；`AI_WEB_TIMEOUT_MS` 默认 3500，范围 100–4000 毫秒。页面未显式请求联网时，HTTP 接口保持原有仅本地行为。请求示例：

```json
{"message":"苏轼","context":{"year":1080},"research":{"enabled":true}}
```

响应增加可选 `research`，包含 `status`（ok/empty/unavailable/disabled）、query、results、searchedAt、cached 和 note。`service.mode=rules` 表示未使用生成模型；是否拿到联网资料由 `research.status` 和 results 判断。模型只补充教学追问，事实与资料摘录保持固定。模型超时返回已有答案，不再只返回超时错误。

纯静态站没有网关时，浏览器可按相同固定站点规则直接联网，需要浏览器网络和跨域访问可用；失败仍返回本地课例或记录。重启清除内存检索缓存，“清除本次会话”清除当前页面中的对话。

## 验证

```powershell
node --test scripts/tests/tutor.test.cjs scripts/tests/tutor_research.test.cjs
node scripts/tests/browser_tutor_research.cjs
node --use-env-proxy scripts/tests/research_live.cjs
```

单元与浏览器验收使用明确标注的检索夹具，不调用真实模型；最后一条命令才访问真实公开来源。浏览器报告写入 `docs/verification/browser-tutor-research.json`。本次未部署远端、未实测真实模型供应商。
