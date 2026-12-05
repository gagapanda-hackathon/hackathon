# 项目说明与数据来源

本目录为团队开发副本，包含中国历史交互地图程序（时间轴、疆域政区、人物行迹、地名与史料）。

## 运行

在本目录启动任意静态 HTTP 服务即可浏览：

```bash
python3 -m http.server 8000
```

然后访问 `http://localhost:8000/`。

## 数据来源与授权

- 代码与自行整理的数据采用 **GPL-3.0**（见 `LICENSE`）。
- 历史疆域轮廓、一级政区（刺史部 / 道 / 路 / 省）依据史籍绘制。
- 郡 / 州 / 府级边界源自 **CHGIS V6** 与 **Robert M. Hartwell China Historical GIS**，仅限学术、非商业用途，不再分发。引用格式：

  > CHGIS, Version: 6. © Fairbank Center for Chinese Studies of Harvard University and the Center for Historical Geographical Studies of Fudan University, 2016.

- 现代省界来自 DataV GeoAtlas，按其条款使用。
- 河流、湖泊与周边国家为公有领域数据。
- 地形晕渲基于公有领域的 SRTM / GMTED2010 / ETOPO1 渲染。
- 古琴录音来自 Wikimedia Commons（公有领域）。

## 边界说明

地图中的疆域与政区边界为示意性近似，用于直观呈现各时期大致管辖范围，非测绘成果，不应作为精确或权威边界依据引用。

## 参考资料

边界依据史籍并参照谭其骧主编《中国历史地图集》核对；本仓库不包含该图集的任何图像或数据。
