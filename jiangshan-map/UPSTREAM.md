# 上游与数据来源

本目录是基于「江山时序 Jiangshan Atlas」的团队开发副本。
上游为 https://github.com/DeanChensj/jiangshan-map，基线提交为 `64ee0b91db2cfafd5a66b69390af42e34e1c508a`。保留原作者声明和 GPL-3.0 许可证。
本副本于 2026-12-05 整理。

本副本包含地图程序、可分发的历史疆域与一级政区、人物行迹、地名和史料等。
整理时移除了 CHGIS / Hartwell 派生的郡、州、府级边界及其基准文件，重新生成了地图数据包。
DataV GeoAtlas 的现代省界也未打包，原始预览图由 README 链接到上游。

可在本目录启动静态 HTTP 服务浏览。上游依赖郡州府或现代省界数据的演示和测试需要对应图层。
查看完整地图可使用上游在线版 https://deanchen.me/jiangshan-map/ 。
