# 用户提供的参考校验计数

`prefecture_baseline.json` 原样来自本次用户更新的嵌套副本，共 221 个快照条目，只记录 0.05° 栅格的 overlap / outside 数量，没有坐标或多边形。SHA-256：`fff750e902166a3982613e1b9f09f7717f7f4ced79927e8f401debb96ee05a6d`。

当前整合版 historicalPrefectures=omitted，不能用这份表证明已提供或已验证郡州府几何。它不是活动几何基准，不进入静态产物或镜像。来源登记在 `data/dataset-profile.json`；检查入口为 `node scripts/audit_prefectures.js --check`，当前明确输出 NOT_AVAILABLE。

用户的完整输入副本未修改，受限运行包未合入。原 CHGIS / Hartwell 数据的许可与来源声明保持，保存计数不意味着获得原始几何再分发授权。维护责任为项目维护者；本次未新增史料或历史事实。
