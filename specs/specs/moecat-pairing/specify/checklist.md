# moecat-pairing · 确认区（CHK 需求澄清 + DEC 设计决策）

> 临时确认区：条目人工答复后先回流需求份/设计份、核验到位再删、分节删空移除、全部分节清空后删除本文件不存档。

## 20261211_ble-native-link

### CHK（需求澄清）

- **CHK-1** Android API<31（Android 11 及以下）的蓝牙权限口径：合并 manifest 已含 `BLUETOOTH`/`BLUETOOTH_ADMIN`/`ACCESS_FINE_LOCATION`；运行时请求是否按 API 版本分支（12+ 请求 `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`，<31 请求 `ACCESS_FINE_LOCATION`）？
  推荐: 按版本分支请求（AC-29 已按此写）；目标真机为 Android 10（CLT-AL00），实际会走 `ACCESS_FINE_LOCATION` 分支，真机验收即覆盖该分支。
  A:
- **CHK-2** 扫描结果是否设 RSSI 阈值（如低于 -90dBm 丢弃）？
  推荐: 不设阈值，仅按 RSSI 降序呈现——阈值会造成"看得见却搜不到"的反直觉；弱信号设备也应可尝试连接。
  A:
- **CHK-3** Wi-Fi 扫描依赖位置服务：Android 系统在位置服务关闭时返回空扫描结果。是否在空结果且位置服务关闭时给出「请开启位置服务」引导（区别于权限拒绝提示）？
  推荐: 是——检测位置服务状态，关闭时给专门引导文案（新文案键 `pair.wifi.location_off`），权限拒绝仍走 AC-26 既有降级文案。
  A:
- **CHK-4** 蓝牙未开启的引导形态：AC-36 写的是「引导提示就地呈现」——是否需要一键跳转系统蓝牙设置（`ACTION_REQUEST_ENABLE` Intent）？
  推荐: 是——提示文案 + 「去开启」按钮。跳转实现修正为 `Linking.openSettings()`（RN 内置、零原生改动；ble-plx 不含请求开启接口，Intent 方案需自写原生模块不值得）；返回 App 后自动重查适配器状态并恢复扫描入口（design §6.3 已按此口径）。
  A:

### DEC（设计决策）

- **DEC-1** BLE 库选型：① `react-native-ble-plx`（已装、合并 manifest 已含蓝牙权限声明、API 覆盖扫描/连接/GATT/notify）② `react-native-ble-manager`（事件式 API，需自行封装 Promise）③ 自写原生模块（成本最高）。
  推荐: ① `react-native-ble-plx`——依赖已在库位、能力全覆盖、Promise 风格契合现有 `transport` 抽象；取舍：② 需额外封装层、③ 违反简洁基线。
  A:
- **DEC-2** DH 密钥交换与加密实现层：① 纯 JS（`BigInt` 大数模幂 + 既有 CryptoJS AES-CTR）② 原生模块（Java BigInteger + javax.crypto）。
  推荐: ① 纯 JS——固件 `DH_PARAM_LEN_MAX` 内（预计 ≤3072bit）BigInt 模幂耗时毫秒级可接受；零新增原生面；取舍：② 性能优但新增原生面与维护成本，仅当 U-2 核实超宽位才升级。
  A:
- **DEC-3** BluFi 帧字节序列化（SOF 0x09/版本/序列号/长度/CRC8/EOF + 分包）落位：① `ble/blufi.ts` 内扩展（帧对象 → 字节编码/解码一体）② 独立 `ble/frame.ts` 新文件。
  推荐: ① 在 `blufi.ts` 内扩展——协议编解码同源内聚，避免新文件与协议常量双处引用；取舍：② 仅当 blufi.ts 膨胀超 ~300 行才拆。
  A:
- **DEC-4** GATT notify 数据解析口径：`react-native-ble-plx` 回调给 base64 字符串——是否在传输层统一 base64 → `Uint8Array` 再交 BluFi 帧重组器？
  推荐: 是——传输层出口统一为 `Uint8Array` 字节流，帧重组器只认字节（与写入侧对称）；取舍：直接传 base64 会让协议层携带传输编码知识，分层不净。
  A:
