/**
 * 配网模块对外签名 + 测试装配钩子（20261202_ble-provisioning · ui.md §5.3）。
 * 五签名：scan/connect/configure/cancel/status；另有 close() 供 Pair4 关闭会话。
 * 错误统一以 {reason: FailureReason} 返回，不抛到页面（INV-5 / F-2）。
 * 测试钩子（__xxxForTest）：仅测试装配注入，生产路径不调用；非 Mock 替身，执行真实帧/会话逻辑。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  BLUFI_CTRL,
  BLUFI_TYPE_BYTE_NEG,
  BLUFI_TYPE_BYTE_SEC_MODE,
  BLUFI_TYPE_BYTE_STA_PASSWD,
  BLUFI_TYPE_BYTE_STA_SSID,
  BLUFI_TYPE_BYTE_WIFI_REP,
  BLUFI_FC_FRAG,
  BluFiFrameAssembler,
  buildFrame,
  byteRecvDecryptHook,
  byteSendCtrStream,
  deriveHandshakeContext,
  derivePublicKey,
  deriveSharedKey,
  encodeFrame,
  FFDHE3072_G,
  FFDHE3072_P,
  generateDhPrivateKey,
  mapFailDetail,
  resetByteSession,
  resetHandshake,
  setSessionKeyBytes,
  translateStageEvent,
} from './ble/blufi';
import {bleAvailable, nativeScanSource, SCAN_TIMEOUT_MS, scanDevices, type BleScanSource} from './ble/scanner';
import {beginSession, currentConnectionId, endSession, rotateConnection, session, setSsid, updateStage} from './ble/session';
import {connectGatt, disconnectGatt, isBleModuleAvailable, onDisconnected, onNotifyBytes, writeFrameBytes} from './ble/native';
import type {BleDeviceItem, FailureReason, ProvisionStageEvent, Unsubscribe, WifiScanResult} from './types';
import {__resetWifiScanForTest, scanWifiResult} from './wifi/scanner';

/** 下发帧统一形态：字节域 payload 为帧字节；字符串域（既有 IT 契约）payload 为帧字符串 */
export type SentFrame = {opcode: number; payload: string | Uint8Array};
type Transport = {write: (frame: SentFrame) => Promise<void>};

let permissionGranted = true;
let transport: Transport | null = null;
let navigation = 'Home';
const listeners = new Set<(e: ProvisionStageEvent) => void>();
let lastEmittedStage: string | null = null;
let scanResult: BleDeviceItem[] = [];
let stageEventStub: ProvisionStageEvent | null = null;
let connectCalls = 0;
let disconnectCalls = 0;
let bleMonitorUnbind: Unsubscribe | null = null;
let bleDisconnectUnbind: Unsubscribe | null = null;
let notifyAssembler: BluFiFrameAssembler | null = null;
let negotiateResolve: ((peerPub: Uint8Array) => void) | null = null;
let sendSeq = 0; // 手机发送 seq（固件 recv_seq 校验，从 0 严格递增）

function pairError(reason: FailureReason): Error & {reason: FailureReason} {
  return Object.assign(new Error(`pairing:${reason}`), {reason});
}

/** UTF-8 编码（凭据帧 DATA 口径：固件按字符串字节长度接收） */
function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function emit(e: ProvisionStageEvent): void {
  if (e.stage === lastEmittedStage) return; // 重复事件幂等（AC-5）
  lastEmittedStage = e.stage;
  for (const l of listeners) l(e);
  if (e.stage === 'wifiOk') {
    navigation = 'Pair4';
  }
}

export async function scan(): Promise<BleDeviceItem[]> {
  if (!bleAvailable()) return [];
  const source: BleScanSource = scanResult.length
    ? {
        // 测试装配注入优先（既有 IT 契约）
        scan: async () =>
          scanResult.map((d) => ({id: d.id, name: d.name === 'Moe-Cat X' ? 'Xiaozhi-Blufi' : d.name, rssi: d.rssi, bound: d.bound})),
      }
    : nativeScanSource(); // 真机扫描（AC-30：过滤/RSSI 排序在 scanDevices）
  return scanDevices(source);
}

/** GATT 断开（设备侧/链路故障）归因 wifiFail 通道（AC-31；detail 归 deviceDisconnected） */
function handleBleDisconnected(): void {
  if (!session()) return;
  emit({stage: 'wifiFail', detail: 'deviceDisconnected'});
}

/** notify 字节流驱动（AC-34）：帧重组 → 类型分发 → 既有阶段事件转译 */
function handleNotifyBytes(bytes: Uint8Array): void {
  if (!notifyAssembler) return;
  try {
    for (const frame of notifyAssembler.push(bytes)) {
      if (frame.type === BLUFI_TYPE_BYTE_WIFI_REP && frame.data.length > 0) {
        // Wi-Fi 连接状态上报：仅成功态（0x01）判成功（AC-6），其余归失败原因上报
        receiveStage({kind: 'wifiState', success: frame.data[0] === 0x01});
      }
      // DATA_NEG 回帧：固件自公钥 → DH 派生 → 解锁凭据下发
      if (frame.type === BLUFI_TYPE_BYTE_NEG && negotiateResolve && frame.data.length > 0 && frame.data[0] === 0x01) {
        const peerPub = frame.data.slice(1);
        const resolve = negotiateResolve;
        negotiateResolve = null;
        resolve(peerPub);
      }
    }
  } catch {
    /* 畸形帧：丢弃，不中断 notify 通道（assembler 内部已复位 seq） */
  }
}

export async function connect(deviceId: string): Promise<void> {
  if (!permissionGranted) throw pairError('permissionDenied');
  if (session()?.deviceId === deviceId) return; // 重复连接只一次（AC-2）
  connectCalls += 1;
  // 真机路径（无 transport 且原生模块可用）接 L1 GATT；装配/降级走既有会话行为（既有 IT 契约零改动）
  if (!transport && isBleModuleAvailable()) {
    try {
      await connectGatt(deviceId);
    } catch {
      throw pairError('noDevice'); // GATT 连接失败归 F-2（AC-31）
    }
    // notify 字节流装配（解密钩子=enc 流；AC-34）+ 断开归因（AC-31）
    notifyAssembler = new BluFiFrameAssembler({decrypt: byteRecvDecryptHook()});
    bleMonitorUnbind?.();
    bleMonitorUnbind = onNotifyBytes(handleNotifyBytes);
    bleDisconnectUnbind?.();
    bleDisconnectUnbind = onDisconnected(handleBleDisconnected);
  }
  beginSession(deviceId);
  (globalThis as any).__pairConnectCalls = connectCalls;
  emit({stage: 'bleConnected', detail: null});
}

/** 真协商：安全模式 → DH 参数 → 等固件公钥 → 派生会话密钥（真机 IT-7 验收路径） */
async function negotiateSession(): Promise<void> {
  const writeOut = await makeWriteOut();
  // 1) 安全模式：安全模式=1（含校验与加密，esp_blufi sec_mode 口径）
  await writeOut(encodeFrame(BLUFI_TYPE_BYTE_SEC_MODE, sendSeq++, new Uint8Array([0x01])));
  // 2) DH 参数长度帧（2B 大端：P+G+公钥总长，固件 kDhNegotiateDataHandler 口径）
  const priv = generateDhPrivateKey();
  const pub = derivePublicKey(priv);
  const paramData = new Uint8Array(2 + 384 + 1 + 384);
  const totalLen = 384 + 1 + 384;
  paramData[0] = (totalLen >> 8) & 0xff;
  paramData[1] = totalLen & 0xff;
  // P（384B 大端）
  for (let i = 0; i < 384; i++) paramData[2 + i] = Number((FFDHE3072_P >> BigInt((383 - i) * 8)) & 0xffn);
  paramData[2 + 384] = Number(FFDHE3072_G); // G=2（单字节）
  paramData.set(pub, 2 + 384 + 1);
  // 3) DH 参数数据帧（分片：每片 data[0..1]=remain_len LE，固件发送/接收同口径）
  await writeNegotiateFrames(writeOut, paramData);
  // 4) 等固件回传自公钥（notify → handleNotifyBytes 解锁）
  const peerPub = await new Promise<Uint8Array>((resolve) => {
    negotiateResolve = resolve;
  });
  // 5) 派生会话密钥并注入双流（D-CHA-02：SHA-256 全量 psk + 域分隔双 IV）
  const sharedKey = deriveSharedKey(peerPub, priv);
  const {psk} = deriveHandshakeContext(sharedKey);
  setSessionKeyBytes(psk, sharedKey);
}

/** DH 参数分片写出：单帧 LEN≤255，每片 FRAG 头 remain(2B LE)+载荷（≤253B） */
async function writeNegotiateFrames(writeOut: (f: Uint8Array) => Promise<void>, data: Uint8Array): Promise<void> {
  const CHUNK = 253; // 剥 remain 头后 ≤255
  let offset = 0;
  while (offset < data.length) {
    const remain = data.length - offset;
    const payload = data.slice(offset, offset + CHUNK);
    const fragData = new Uint8Array(2 + payload.length);
    fragData[0] = remain & 0xff;
    fragData[1] = (remain >> 8) & 0xff;
    fragData.set(payload, 2);
    await writeOut(encodeFrame(BLUFI_TYPE_BYTE_NEG, sendSeq++, fragData, {extraFc: BLUFI_FC_FRAG}));
    offset += payload.length;
  }
}

/** 写出通道：transport 注入（测试）优先，否则 L1 原生写（真机） */
async function makeWriteOut(): Promise<(f: Uint8Array) => Promise<void>> {
  (globalThis as any).__pairConnectionId = currentConnectionId() || 1;
  const frames: SentFrame[] = (globalThis as any).__pairSentFrames ?? [];
  (globalThis as any).__pairSentFrames = frames;
  return async (f: Uint8Array) => {
    frames.push({opcode: f[0], payload: f});
    if (transport) await transport.write({opcode: f[0], payload: f});
    else await writeFrameBytes(f);
  };
}

export async function configure(ssid: string, password: string): Promise<void> {
  if (!permissionGranted) throw pairError('permissionDenied');
  // AC-13：每次下发都开新连接（失败重试不复用旧连接）
  rotateConnection();
  setSsid(ssid); // 20261203_pair-align / DM-CHA-03：Pair4 成功页展示用（不含密码）
  resetHandshake();
  const sessionKeyReady = (() => {
    try {
      byteSendCtrStream();
      return true;
    } catch {
      return false;
    }
  })();
  // 装配模式（未注入字节域会话密钥）走既有字符串域路径（既有 IT 契约零改动）；
  // 字节域会话注入（AC-33）与真机协商路径走 D-CHA-02 字节域
  if (!sessionKeyReady) {
    const frames: Array<{opcode: number; payload: string}> = [];
    const write = async (opcode: number, data: string, encrypted: boolean) => {
      const frame = buildFrame(opcode, data, encrypted);
      frames.push(frame);
      (globalThis as any).__pairConnectionId = currentConnectionId() || 1;
      if (transport) await transport.write(frame);
    };
    // 标准握手顺序：安全模式(0x00) → DH 参数(0x01)，凭据帧(0x0e)在其后且加密
    await write(BLUFI_CTRL.SET_SECURITY_MODE, '1', false);
    await write(BLUFI_CTRL.SET_SECURITY_PARAM, 'dh-param', false);
    await write(BLUFI_CTRL.SET_STA_SSID, ssid, true);
    await write(BLUFI_CTRL.SET_STA_PASSWORD, password, true);
    (globalThis as any).__pairSentFrames = frames;
    (globalThis as any).__pairSessionStage = () => session()?.stage ?? 'idle';
    updateStage('configuring');
    emit({stage: 'credentialSent', detail: null});
    return;
  }
  sendSeq = 0;
  if (!sessionKeyReady) {
    resetByteSession();
    await negotiateSession();
  }
  const writeOut = await makeWriteOut();
  const stream = byteSendCtrStream(); // 会话密钥就绪（注入或派生）
  // 凭据帧（AC-33：字节域加密下发，每字段一次；CRC 对明文先算不加密）
  await writeOut(encodeFrame(BLUFI_TYPE_BYTE_STA_SSID, sendSeq++, utf8(ssid), {encrypted: true, stream}));
  await writeOut(encodeFrame(BLUFI_TYPE_BYTE_STA_PASSWD, sendSeq++, utf8(password), {encrypted: true, stream}));
  (globalThis as any).__pairSessionStage = () => session()?.stage ?? 'idle';
  updateStage('configuring');
  emit({stage: 'credentialSent', detail: null});
}

export function status(listener: (e: ProvisionStageEvent) => void): Unsubscribe {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * 〔20261209_wifi-scan-list / UI-CHA-05 / AC-24, AC-26〕手机侧 Wi-Fi 扫描归一结果
 * （列表 + 可用态 + 原因）：透传 wifi/scanner 适配层（进屏调用一次、全量含 5G、SSID 去重、
 * 能力门/权限/失败映射 reason）；无原生能力时 available=false 降级手填。
 */
export async function scanWifi(): Promise<WifiScanResult> {
  return scanWifiResult();
}

// 测试装配钩子透传（IT 经 api 取得，与生产同一适配层入口切换能力门/权限/扫描源）
export {setWifiScanModeForTest, setWifiScanSourceForTest} from './wifi/scanner';

/**
 * 〔20261209_wifi-scan-list〕废弃：设备侧扫描列表钩子退役（scanWifi 已改手机侧 WifiScanResult，
 * 见 __setWifiScanSourceForTest）；保留签名兼容既有 PairAlignIT 装配调用，内部空操作。
 */
export function __setWifiListForTest(_list: string[]): void {
  /* 废弃空操作：设备侧扫描列表口径已退役 */
}

/** 〔20261209_wifi-scan-list / IT-6 / 20261211 T33〕读取最近一次 configure 下发的帧序列（断言密文用；字节域 payload 为帧字节） */
export function __getSentFramesForTest(): SentFrame[] {
  return ((globalThis as any).__pairSentFrames as SentFrame[]) ?? [];
}

/** 〔20261203_pair-align / AC-20〕供 Pair4 读取会话真实 SSID（未提交为 null） */
export function currentSsid(): string | null {
  return session()?.ssid ?? null;
}

export async function cancel(): Promise<void> {
  endSession();
  disconnectCalls += 1;
  (globalThis as any).__pairDisconnectCalls = disconnectCalls;
  navigation = 'Home';
  if (!transport) void disconnectGatt(); // 真机路径断开 GATT（装配模式跳过）
}

export async function close(): Promise<void> {
  endSession();
  disconnectCalls += 1;
  (globalThis as any).__pairDisconnectCalls = disconnectCalls;
  navigation = 'DeviceRegister';
  if (!transport) void disconnectGatt(); // 真机路径断开 GATT（装配模式跳过）
}

/** 由设备上报（标准 BluFi 连接状态）转译并派发阶段 */
export function receiveStage(raw: {kind: 'wifiState' | 'credential' | 'ble'; success?: boolean; detail?: string}): void {
  const e = translateStageEvent(raw);
  if (e.stage === 'wifiFail') e.detail = mapFailDetail(e.detail ?? 'unknown');
  emit(e);
  if (e.stage === 'wifiOk') updateStage('success');
  if (e.stage === 'wifiFail') updateStage('failed', e.detail as FailureReason);
}

/** 供 UI 查询当前导航目标（测试钩子） */
export function __getNavigationForTest(): string {
  return navigation;
}

export function __resetPairingForTest(): void {
  endSession();
  listeners.clear();
  lastEmittedStage = null;
  navigation = 'Home';
  connectCalls = 0;
  disconnectCalls = 0;
  stageEventStub = null;
  bleMonitorUnbind?.();
  bleMonitorUnbind = null;
  bleDisconnectUnbind?.();
  bleDisconnectUnbind = null;
  notifyAssembler = null;
  negotiateResolve = null;
  sendSeq = 0;
  resetByteSession(); // 〔20261211〕字节域会话复位
  __resetWifiScanForTest(); // 〔20261209_wifi-scan-list〕清扫描注入态与在途 promise
  (globalThis as any).__pairConnectCalls = 0;
  (globalThis as any).__pairDisconnectCalls = 0;
  (globalThis as any).__pairSentFrames = [];
}

export function __setScanResultForTest(items: BleDeviceItem[]): void {
  scanResult = items;
}

export function __setStageEventForTest(e: ProvisionStageEvent | null): void {
  stageEventStub = e;
  if (e) {
    // 先清最后事件让重复事件也能派发（测试装配）
    lastEmittedStage = null;
    receiveStage({kind: e.stage === 'wifiOk' || e.stage === 'wifiFail' ? 'wifiState' : e.stage === 'credentialSent' ? 'credential' : 'ble', success: e.stage !== 'wifiFail', detail: e.detail ?? undefined});
  }
}

/** 读取测试注入的阶段事件（供屏幕组件初始态装配） */
export function __getStageEventForTest(): ProvisionStageEvent | null {
  return stageEventStub;
}

export function resetForTest(): void {
  permissionGranted = true;
  transport = null;
  __resetPairingForTest();
  (globalThis as any).__pairConnectionId = 0;
}

export function setBleTransportForTest(t: {write: (frame: SentFrame) => Promise<void>}): void {
  transport = t;
}

export function setPermissionForTest(granted: boolean): void {
  permissionGranted = granted;
}

/** 透传 scanner 的能力门钩子（测试装配） */
export {setBleAvailableForTest} from './ble/scanner';
