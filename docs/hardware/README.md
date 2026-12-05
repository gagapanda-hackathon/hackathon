# 诗词时空盒硬件交接

首版使用 **ESP32-P4 Function EV Board、原装 7 寸触摸屏、原 LCD 转接板和排线**。准备 USB-C 供电线、一根可传数据的 USB 线、一台带蓝牙的 Windows 笔记本和一部真机手机。笔记本运行本地模型，手机和笔记本分别通过低功耗蓝牙连接开发板。

## 接线与供电

断电后接排线。使用原装 **15 针反向 LCD 排线**，按连接器的 1 脚及金手指方向安装。

| LCD 转接板 | 接到哪里 | 用途 |
| --- | --- | --- |
| `J3` | P4 主板的 `MIPI DSI` | 传显示和触摸信号 |
| `J6 RST_LCD` | P4 `GPIO27` | 屏幕复位 |
| `J6 PWM` | P4 `GPIO26` | 背光控制 |
| `J1 USB-C` | 独立 USB 电源 | 给 LCD 转接板供电 |

P4 主板单独供电。采用转接板 `J1` 供电时，按乐鑫接线方案留空 `J6` 上用于主板供电的 `5V`、`GND` 两针。刷写和抓日志时看主板丝印，v1.4 用 `USB-to-UART`，v1.5.2 用 `USB Serial/JTAG`。原相册识别到的 `revision v1.3` 是芯片版本，实物 PCB 版本仍需核对。[乐鑫 v1.4 接线](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32p4/esp32-p4-function-ev-board/user_guide_v1.4.html#hardware-setup) · [乐鑫 v1.5.2 接线](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32p4/esp32-p4-function-ev-board/user_guide.html#hardware-setup)

## 原屏软件配置

沿用原相册的 **1024 × 600、EK79007、两条 DSI 数据线、RGB565 和双帧缓冲**。在板级支持包的显示配置里选 `LCD 1024x600 - ek79007` 和 `RGB565`，对应 `CONFIG_BSP_LCD_TYPE_1024_600` 和 `CONFIG_BSP_LCD_COLOR_FORMAT_RGB565`。GT911 触摸通过排线走 I²C，原配置为 `GPIO7`（SDA）、`GPIO8`（SCL）、400 kHz。原相册记录的依赖组合是 ESP-IDF 6.0.2、板级支持包 4.1.1、LVGL 9.2.2。[乐鑫板级支持包](https://components.espressif.com/components/espressif/esp32_p4_function_ev_board/versions/4.1.1) · [ESP-IDF 6.0.2 屏幕驱动说明](https://docs.espressif.com/projects/esp-idf/en/v6.0.2/esp32p4/api-reference/peripherals/lcd/dsi_lcd.html)

## 双蓝牙联调

板载 **ESP32-C6-MINI-1** 负责 Wi-Fi 和蓝牙。P4 通过 ESP-Hosted 和板载 SDIO 使用它的蓝牙。P4 固件提供 BLE GATT 服务，笔记本和手机作为两个客户端。配置至少两个并发连接，第一台连上后重新开启广播，让第二台也能连上。原相册固件的蓝牙配置处于关闭状态，双连接仍待在目标板和手机上验证。[乐鑫 ESP-Hosted 指南](https://github.com/espressif/esp-hosted-mcu/blob/main/docs/getting-started-mcu.md) · [乐鑫 BLE 多连接指南](https://docs.espressif.com/projects/esp-idf/en/v6.1.1/esp32c6/api-guides/ble/ble-multiconnection-guide.html)

## 实机联调顺序

1. 冷启动，确认背光、画面、中文显示和四角触摸正常。
2. 手机、笔记本分别连 P4，再验证两台同时在线，以及任一端断开后重新连接。
3. 手机发送一句中文，经 P4 转给笔记本。笔记本先回一条固定文本，核对手机和 7 寸屏都显示同一条回复，再接本地模型。

## 原始 PDF

以下文件来自乐鑫开发板手册的公开下载区，保留原始 PDF。

| 资料 | 用途 |
| --- | --- |
| 主板原理图 [v1.4](reference/esp32-p4-function-ev-board-v1.4-schematics.pdf) / [v1.5.2](reference/esp32-p4-function-ev-board-schematics_v1.52.pdf) | 按主板丝印选择对应版本，核对调试口、GPIO 和板载 C6 连接。 |
| LCD 转接板 [原理图](reference/esp32-p4-function-ev-board-lcd-subboard-schematics.pdf) / [PCB 布局图](reference/esp32-p4-function-ev-board-lcd-subboard-pcb-layout.pdf) | 查 `J1` 供电、`J3` 排线、`J6` 复位与背光，以及接插件在实物上的位置。 |
| [7 寸面板规格书](reference/display_datasheet.pdf) | 核对 AML070JGI50-07403L 的尺寸、引脚和显示时序。 |
| [EK79007AD 数据手册](reference/display_driver_chip_EK79007AD_datasheet.pdf) | 调试屏幕初始化时查显示控制器的命令和时序。 |
