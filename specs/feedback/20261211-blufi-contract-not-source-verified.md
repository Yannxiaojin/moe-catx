# feedback：外部协议契约（帧格式/校验/密钥派生）设计必须逐段源码核实，禁止凭文档记忆转写

## 触发场景

需求 `20261211_ble-native-link` 阶段 B（T30 编写向量档前）发现：冻结设计 D-CHA-01 §6.1 的 esp_blufi 固件契约三处与固件/框架源码不符——① 帧格式写成 `SOF(0x09)+VER|FC+SEQ+LEN(2B LE)+DATA+CRC16+EOF(0x0A)`，而 IDF v6 NimBLE esp_blufi 的 GATT 实际载荷是 `TYPE(1B)|FC(1B)|SEQ(1B)|LEN(1B)|DATA|[CRC(2B LE)]`（`struct blufi_hdr`，无 SOF/VER/EOF、LEN 单字节）；② CRC 写「poly 0x1021 init 0x55AA」，实际为 `esp_crc16_be(0, &seq, len+2)`（≡CRC-16/CCITT-FALSE，覆盖 SEQ+LEN+DATA）；③ 密钥派生写「MD5(share[:16])→psk 16B」，实际为 `psa_hash_compute(SHA-256, share_key 全量)→psk 32B`（AES-256）+ IV=SHA-256("blufi_enc"/"blufi_dec"‖share_key)[:16] 域分隔双 CTR 连续流。

## 问题证据

- 固件侧：`xiaozhi-esp32-embedded2/components/board_moe/moe_bluetooth.cc` `_crc_checksum`（`esp_crc16_be(0,…)`)、`_dh_negotiate_data_handler`（SHA-256 派生 + setup_cipher 域分隔 IV）、`_aes_encrypt`（`(void)iv8` 会话级连续流）。
- 框架侧：IDF `components/bt/common/btc/profile/esp/blufi/blufi_int.h`（`struct blufi_hdr` TYPE/FC/SEQ/LEN(1B)）、`blufi_prf.c`（checksum 覆盖范围与「先 CRC 后加密 DATA」顺序）、`esp_rom/patches/esp_rom_crc.c`（crc16_be 表 poly 0x1021、~0xFFFF 语义）。
- 设计稿虽声明「已读 moe_bluetooth.cc/.h 核实」，但帧格式/CRC/派生三处系按官方文档与常见实现记忆转写、未逐段核对源码；若未在向量档编制前（T30）精读源码，将直接固化错误向量并与真机互通失败（IT-7 才暴露，返工成本高）。

## 处置（本次）

按 I-4.2 回流：D-CHA-02/DM-CHA-02/TC-CHA-02 已落（design §6.1、data-model §2.8、integration-test IP-8、tasks T30/T33），随后按源码口径生成向量与实现。

## 回流落点建议（不实时回补，待用户挑选）

- **落点**：`.codebuddy/skills/specify/SKILL.md` 设计份「技术上下文/契约」章节 + `.codebuddy/skills/implement/SKILL.md` 阶段 A 拆任务输入项。
- **建议**：新增一条硬判据——「凡与外部系统（固件/服务端/平台）的**字节级/接口契约**（帧格式、校验算法、加密/派生、编码常量）对接，设计份必须逐段引用对端**源码**（文件+函数名）作事实依据，禁止凭官方文档或既有经验转写；对端源码不可得时须在 checklist 显式登记 U-n 待核实项、不得冻结」；implement 阶段 A 拆「向量/互通类任务」时把「对端源码回放」列为输入六要素的硬前置。
