# 江山时序 2.2 · 历史时空探究学习平台

让诗词、人物与历史事件回到具体的时间和地点，再用证据、比较与实验形成自己的解释。

[在线体验](https://gagapanda-hackathon.github.io/hackathon/) · [项目仓库](https://github.com/gagapanda-hackathon/hackathon) · [反馈与建议](https://github.com/gagapanda-hackathon/hackathon/issues) · [构建状态](https://github.com/gagapanda-hackathon/hackathon/actions)

<p><a href="README_ZH.md">原地图功能详解</a> · <a href="docs/2.2-learning.md">2.2 学习闭环说明</a> · <a href="docs/2.0-runbook.md">运行与配置</a></p>

## 我们的思路

读到“黄州”“赤壁”或“剑外忽传收蓟北”时，理解不应停留在背诵地名和结论。学习者需要知道事情发生在什么时候、地点如何变化、原文能支持什么，以及哪些解释仍待查证。

我们在江山时序地图基础上，把它逐步做成一套可操作的探究学习工具：

1. **观察**：拖动时间轴，比较两个时期，查看人物与地点。
2. **查证**：把诗词原句、来源卡和地图位置放在一起核对。
3. **模拟**：控制变量运行丝路情景实验，解释排序变化。
4. **探究**：向导师提问，沿已有证据继续追问。
5. **反馈**：完成方法练习或诗词作答，查看本机练习记录与下一步建议。

## 现在可以做什么

| 模块 | 学习操作 |
| --- | --- |
| 历史地图 | 浏览历史时期、古今地名、人物行迹与编年事件；保留点人溯事（Person Chronicles）和舆图寻址（Map Pinpoint · Ancient Place Quiz）。 |
| 时空对比 | 选择 A/B 年份，以滑杆、分屏或叠加观察变化，共用镜头；支持分享与导出。 |
| 丝路实验 | 调整距离、地形与安全权重，比较成本贡献和同版本基准；展示公式、参数、假设与模型版本。 |
| AI 导师 | 查询本地地图、人物与诗词，展示来源、不确定性和追问；可选择联网查证及可选模型。 |
| 古诗词教学 | 提供杜甫归程、苏轼赤壁课例；支持逐句阅读、教师校订、学生练习、投屏和课例导入导出。 |
| 本机学习记录 | 记录诗词本轮每题首次作答，以及对比、实验、导师中的方法练习；提供六个技能维度、最近记录、渐进计分、任务建议、导出与清空。 |

记录依据实际提交更新。未练习的维度显示“尚无记录”；分数是练习表现，不是标准化能力测评。导师默认不接收学习记录，勾选后仅接收已练习技能的简要分数，不包含作答历史。

## 从一个问题开始

- [对比秦汉时期](https://gagapanda-hackathon.github.io/hackathon/?compare=1&yearA=-221&yearB=-60&mode=swipe)：核对两侧年份，描述变化与资料限制。
- [查看苏轼行迹](https://gagapanda-hackathon.github.io/hackathon/?person=sushi)：区分文学写作语境和历史事件参考点。
- [杜甫归程课例](https://gagapanda-hackathon.github.io/hackathon/?poetry=dufu)：从原句、释义和路线进入学生练习。
- [苏轼赤壁课例](https://gagapanda-hackathon.github.io/hackathon/?poetry=sushi)：结合原句查证，再向导师追问。
- [专题阅读](https://gagapanda-hackathon.github.io/hackathon/topics/)：从人物、地点和主题页面回到地图。

完成对比或实验后点击“完成探究练习”，在导师回答下点击“完成查证练习”；诗词学生视图提交后记录本轮首次作答。顶部“学习记录”可查看反馈、导出或清空。

## 快速启动

建议使用 **Node.js 24**。公开版无需模型密钥，也不要求受限学术数据：

```bash
git clone https://github.com/gagapanda-hackathon/hackathon.git
cd hackathon/jiangshan-map
node --use-env-proxy scripts/start_local.cjs --public
```

打开 [本机公开版](http://127.0.0.1:8787/)。也可使用统一入口 `node server/app.cjs`。地图、对比、实验、已有诗词课例和学习记录在同一个网页内使用。

已有课例与项目资料可离线使用；联网查证需要来源可达，自定义作品的完整模型分析需要相应服务配置。模型或网络不可用时，保留本地资料与规则提示。可选模型、环境变量、Docker 与故障处理见 [运行说明](docs/2.0-runbook.md)。密钥只配置在服务端，不能填入前端脚本或浏览器存储。

## 公开版与本地学术版

两版共用功能代码，数据范围不同：

| 版本 | 数据与访问范围 |
| --- | --- |
| 公开版 | 可分发的历史轮廓、现代省界参照及已有文字资料，适合在线演示与公开部署。 |
| 本地学术版 | 在明确具备使用权限的完整源上增加郡州府图层，仅限本机学术非商业使用，不得再分发。 |

本地学术产物和受限输入不包含在公开仓库中。有相应数据时，按 [双版本说明](docs/2.0-dual-distribution.md) 生成 `_academic`；启动脚本会核对共享应用版本并保留旧产物。本地学术版默认使用 [8788 端口](http://127.0.0.1:8788/)，公开打包器会拒绝学术产物。

学习画像按当前站点保存在浏览器本机，不收集姓名、身份证或设备位置。清空学习记录只处理自己的存储，实验与课例有各自的保存入口。

## 开发与接口

课程网页也可通过 `embed=1` 嵌入地图，例如：

追加 `from=1072&to=1126` 可限定课堂使用的时间轴区间。

```html
<iframe src="https://gagapanda-hackathon.github.io/hackathon/?embed=1&year=1080&place=黄州"
  title="黄州历史地图" width="100%" height="480" loading="lazy"></iframe>
```

前端沿用原 SVG 地图控制器与投影。对比、导师、诗词和学习模块按需加载；静态前端与可选服务分开部署。

```javascript
await atlasAPI.comparePeriods({ yearA: -221, yearB: -60, mode: 'swipe' });
await atlasAPI.openPoetry({ template: 'dufu' });
await atlasAPI.askTutor({ message: '苏轼为什么被贬黄州？', context: { year: 1080 } });
await atlasAPI.openLearning();
await atlasAPI.getLearningSummary(); // 仅技能 ID 和已练习维度的简要分数
```

统一服务提供 `/api/app/health`、`/api/ai/tutor`、`/api/ai/health` 和 `/api/poetry`。MCP 通过 `node scripts/mcp_server.js` 启动，具体工具和参数以 `tools/list` 为准。

常用检查：

```bash
node --test scripts/tests/learning.test.cjs
node scripts/build_atlas.js --check
node scripts/audit_sources.js --check
node scripts/sync_version.js --check
node scripts/check_distribution.cjs
node scripts/validate_atlas.js --fast
```

专项结果、浏览器验证及尚未覆盖的范围见 [2.2 学习闭环说明](docs/2.2-learning.md)。在线 CI 状态以本仓库 [Actions](https://github.com/gagapanda-hackathon/hackathon/actions) 为准，历史阶段报告不等于当前构建状态。

## 接下来

- 完善练习任务与教学反馈，增加可核对的课例和来源。
- 继续做真机、可访问性、真实模型及部署验证。
- 探索“诗词时空盒”硬件交互；已有资料见 [硬件交接](../docs/hardware/README.md)，固件与双端连接以实机验证为准。

## 数据、许可与致谢

本项目由 **gagapanda-hackathon** 团队在 [江山时序 Jiangshan Atlas](https://github.com/DeanChensj/jiangshan-map) 基础上继续开发，是团队衍生项目。保留原作者署名、来源说明及 [GPL-3.0 许可证](LICENSE)。

- 历史边界为示意性复原，不能作为精确或权威边界，不据此报告测绘级面积变化。
- 实验是教学模型，**模型模拟，不代表历史事实**；三条丝路廊道起终点不同。
- 出处缺失时明确提示；来源卡的书目关联不等于已重新核验原文。
- CHGIS/Hartwell 派生郡州府层仅限相应条款下的本地学术非商业使用，不得再分发。
- 现代省界及其他数据沿用各自条款，详见 [UPSTREAM.md](UPSTREAM.md) 与 [数据许可清单](docs/data-license-inventory.md)。

问题与勘误请提交到 [本项目 Issues](https://github.com/gagapanda-hackathon/hackathon/issues)。
