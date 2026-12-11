/**
 * L1 原生 BLE 出口（20261211_ble-native-link · design §6.2 第 1 条 / D-CHA-02 源码口径）。
 * 唯一原生出口：blufi/api/屏层不得直接 import react-native-ble-plx（INV）。
 * - 运行时权限按 API 版本分支请求（AC-29）：Android 12+ 为 BLUETOOTH_SCAN/BLUETOOTH_CONNECT，
 *   API<31 为 ACCESS_FINE_LOCATION；请求可重复发起（不永久静默）。
 * - 适配器状态经 BleManager.state()（AC-28/AC-36）；扫描/连接/写/notify 对齐 esp_blufi GATT 契约：
 *   服务 0xFFA0、写 0xFFA1（write-without-response）、notify 0xFFA2（base64 ↔ Uint8Array，DEC-4）。
 * - Web 恒 unavailable、不触发任何原生调用（AC-28）；iOS 同构分支返回 unavailable（U-3 本期不验收）。
 * - 测试钩子（__xxxForTest）仅测试装配注入，生产路径不调用；非 Mock 替身，本层逻辑真实执行。
 */
import {PermissionsAndroid, Linking, Platform} from 'react-native';
import type {Permission, PermissionStatus} from 'react-native/Libraries/PermissionsAndroid/PermissionsAndroid';
import type {BleManager as BleManagerType, Characteristic, Device} from 'react-native-ble-plx';

/** esp_blufi 标准 GATT 契约（D-CHA-01 §6.1） */
export const BLUFI_SERVICE_UUID = '0000ffa0-0000-1000-8000-00805f9b34fb';
export const BLUFI_WRITE_UUID = '0000ffa1-0000-1000-8000-00805f9b34fb';
export const BLUFI_NOTIFY_UUID = '0000ffa2-0000-1000-8000-00805f9b34fb';

export type NativePermission = 'granted' | 'denied';

/** 扫描发现的原始广播样本（广播名未过滤，过滤口径在 scanner.ts） */
export interface NativeScanItem {
  id: string;
  name: string;
  rssi: number;
}

// —— 惰性单例：BleManager 仅在原生可用时创建（Web 解析期不加载库） ——
let manager: BleManagerType | null = null;

function getManager(): BleManagerType | null {
  if (!isBleModuleAvailable()) return null;
  if (!manager) {
    // 动态 require：库为纯原生模块，静态 import 会让 Web/Jest 装配在解析期崩（设计决策，非疏漏）
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-ble-plx') as {BleManager: new () => BleManagerType};
    manager = new mod.BleManager();
  }
  return manager;
}

// —— 测试装配态（生产路径不读写） ——
let testPlatform: string | null = null;
let testPlatformVersion: number | null = null;
let testScanHang = false;
let testDiagnose: 'ok' | 'adapterOff' | 'permissionDenied' | 'unavailable' | null = null;

function platformOs(): string {
  return testPlatform ?? Platform.OS;
}

function platformVersion(): number {
  const v = testPlatformVersion ?? (typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10));
  return Number.isNaN(v) ? 0 : v;
}

/** 模块级可用性：仅 Android 真机可用；Web 恒不可用；iOS 留接口本期返回不可用（U-3） */
export function isBleModuleAvailable(): boolean {
  return platformOs() === 'android';
}

/**
 * 权限驱动接口（测试注入；生产不设置、走真实 PermissionsAndroid）。
 * perms 为本次分支应请求的权限串列表（AC-29 断言 API 分支用）。
 */
export interface PermissionDriver {
  probe(perms: string[]): Promise<NativePermission>;
  request(perms: string[]): Promise<NativePermission>;
}

let testPermissionDriver: PermissionDriver | null = null;

/** 测试装配：注入权限驱动（记录请求串 + 固定结论） */
export function __setPermissionDriverForTest(driver: PermissionDriver | null): void {
  testPermissionDriver = driver;
}

/** 按 API 版本分支应请求/探测的权限串（CHK-1：12+ 为 SCAN/CONNECT，<31 为 FINE_LOCATION） */
export function permissionStringsForPlatform(): Permission[] {
  if (platformVersion() >= 31) {
    return [
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
    ];
  }
  return [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
}

/** 权限探测（不弹窗）：仅读既有授予态（AC-28 能力门三与之一） */
export async function probePermission(): Promise<NativePermission> {
  if (!isBleModuleAvailable()) return 'denied';
  const perms = permissionStringsForPlatform();
  if (testPermissionDriver) return testPermissionDriver.probe(perms);
  try {
    if (perms.length === 2) {
      const [scanOk, connOk] = await Promise.all([
        PermissionsAndroid.check(perms[0]),
        PermissionsAndroid.check(perms[1]),
      ]);
      return scanOk && connOk ? 'granted' : 'denied';
    }
    const locOk = await PermissionsAndroid.check(perms[0]);
    return locOk ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/** 权限请求（可重复发起，AC-29 不永久静默）：按 API 版本分支请求（CHK-1） */
export async function requestPermission(): Promise<NativePermission> {
  if (!isBleModuleAvailable()) return 'denied';
  const perms = permissionStringsForPlatform();
  if (testPermissionDriver) return testPermissionDriver.request(perms);
  try {
    if (perms.length === 2) {
      const granted = await PermissionsAndroid.requestMultiple(perms);
      return perms.every((p) => granted[p] === PermissionsAndroid.RESULTS.GRANTED) ? 'granted' : 'denied';
    }
    const result = await PermissionsAndroid.request(perms[0]);
    return result === PermissionsAndroid.RESULTS.GRANTED ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

// —— 系统设置出口（AC-36「去开启」；唯一原生出口，屏层不直接 import Linking） ——

let testSettingsOpener: (() => void) | null = null;

/** 测试装配：注入设置页打开驱动（记录调用） */
export function __setSettingsOpenerForTest(opener: (() => void) | null): void {
  testSettingsOpener = opener;
}

/** 打开系统设置（蓝牙开启引导；零原生改动，Linking.openSettings） */
export function openBleSettings(): void {
  if (testSettingsOpener) {
    testSettingsOpener();
    return;
  }
  void Linking.openSettings();
}

/** 蓝牙适配器状态（AC-36 引导块判据）：true=已开启 */
export async function probeAdapter(): Promise<boolean> {
  const mgr = getManager();
  if (!mgr) return false;
  try {
    // State 枚举值形如 'PoweredOn'（ble-plx）；小写归一兼容测试注入形态
    const state = String(await mgr.state()).toLowerCase();
    return state === 'poweredon';
  } catch {
    return false;
  }
}

// —— 扫描（RSSI 归集；广播名过滤口径在 scanner.ts，AC-30） ——

let scanning = false;

export async function scanNative(timeoutMs: number): Promise<NativeScanItem[]> {
  const mgr = getManager();
  if (!mgr || scanning) return [];
  if (testScanHang) {
    await new Promise<void>((resolve) => setTimeout(() => resolve(), timeoutMs));
    return [];
  }
  scanning = true;
  const found = new Map<string, NativeScanItem>();
  try {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => resolve(), timeoutMs);
      try {
        mgr.startDeviceScan(null, {allowDuplicates: false}, (error: Error | null, device: Device | null) => {
          if (error) {
            clearTimeout(timer);
            resolve();
            return;
          }
          if (device?.id) {
            found.set(device.id, {id: device.id, name: device.name ?? '', rssi: device.rssi ?? -999});
          }
        });
      } catch {
        clearTimeout(timer);
        resolve();
      }
      void manager; // 哨兵：保持 manager 引用明确
    });
  } finally {
    try {
      mgr.stopDeviceScan();
    } catch {
      /* 扫描未启动/已停止：忽略 */
    }
    scanning = false;
  }
  return [...found.values()];
}

// —— GATT 连接与服务发现（AC-31） ——

let connectedDeviceId: string | null = null;
const disconnectListeners = new Set<() => void>();

export function onDisconnected(cb: () => void): () => void {
  disconnectListeners.add(cb);
  return () => disconnectListeners.delete(cb);
}

export async function connectGatt(deviceId: string): Promise<void> {
  const mgr = getManager();
  if (!mgr) throw new Error('ble unavailable');
  try {
    const device = await mgr.connectToDevice(deviceId, {autoConnect: false});
    await device.discoverAllServicesAndCharacteristics();
    const services = await device.services();
    const hasBlufi = services.some((s) => s.uuid.toLowerCase() === BLUFI_SERVICE_UUID);
    if (!hasBlufi) throw new Error('blufi service not found');
    connectedDeviceId = deviceId;
    // 设备侧断开监听（AC-31 断开归因；重复注册防抖由 Set 保证）
    mgr.onDeviceDisconnected(deviceId, () => {
      if (connectedDeviceId === deviceId) {
        connectedDeviceId = null;
        for (const fn of disconnectListeners) fn();
      }
    });
  } catch (err) {
    connectedDeviceId = null;
    throw err;
  }
}

export async function disconnectGatt(): Promise<void> {
  const mgr = getManager();
  const id = connectedDeviceId;
  connectedDeviceId = null;
  if (!mgr || !id) return;
  try {
    const device = await mgr.connectedDevices([BLUFI_SERVICE_UUID]);
    const target = device.find((d) => d.id === id);
    if (target) await target.cancelConnection();
  } catch {
    /* 已断开：忽略 */
  }
}

// —— 0xFFA1 写（write-without-response，DEC-4 base64 桥） ——

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_ALPHABET[b0 >> 2];
    out += B64_ALPHABET[((b0 & 0x03) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64_ALPHABET[((b1 & 0x0f) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? B64_ALPHABET[b2 & 0x3f] : '=';
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const len = Math.floor((clean.length * 6) / 8);
  const out = new Uint8Array(len);
  let bits = 0;
  let acc = 0;
  let idx = 0;
  for (const ch of clean) {
    acc = (acc << 6) | B64_ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[idx++] = (acc >> bits) & 0xff;
    }
  }
  return out;
}

export async function writeFrameBytes(bytes: Uint8Array): Promise<void> {
  const mgr = getManager();
  if (!mgr || !connectedDeviceId) throw new Error('ble not connected');
  await mgr.writeCharacteristicWithoutResponseForDevice(connectedDeviceId, BLUFI_SERVICE_UUID, BLUFI_WRITE_UUID, bytesToBase64(bytes));
}

// —— 0xFFA2 notify（设备→手机；base64 → Uint8Array，AC-34） ——

export function onNotifyBytes(cb: (bytes: Uint8Array) => void): () => void {
  const mgr = getManager();
  if (!mgr || !connectedDeviceId) return () => undefined;
  const sub = mgr.monitorCharacteristicForDevice(
    connectedDeviceId,
    BLUFI_SERVICE_UUID,
    BLUFI_NOTIFY_UUID,
    (error: Error | null, characteristic: Characteristic | null) => {
      if (error || !characteristic?.value) return;
      try {
        cb(base64ToBytes(characteristic.value));
      } catch {
        /* 畸形 base64：丢弃，不中断 monitor */
      }
    },
  );
  return () => sub.remove();
}

// —— 诊断（AC-36 引导块判据：权限已授但适配器关 → adapterOff） ——

export type BleCapabilityDiagnosis = 'ok' | 'adapterOff' | 'permissionDenied' | 'unavailable';

export async function diagnoseBleCapability(): Promise<BleCapabilityDiagnosis> {
  if (testDiagnose) return testDiagnose;
  if (!isBleModuleAvailable()) return 'unavailable';
  if ((await probePermission()) !== 'granted') return 'permissionDenied';
  return (await probeAdapter()) ? 'ok' : 'adapterOff';
}

// —— 测试装配钩子（仅测试注入，生产路径不调用） ——

/** 测试装配：覆写平台口径（web 断言 AC-28 Web 恒不可用） */
export function __setPlatformForTest(os: string | null): void {
  testPlatform = os;
}

/** 测试装配：覆写平台 API 版本（AC-29 权限分支） */
export function __setPlatformVersionForTest(version: number | null): void {
  testPlatformVersion = version;
}

/** 测试装配：扫描挂起（AC-30 超时空列表） */
export function __setScanHangForTest(hang: boolean): void {
  testScanHang = hang;
}

/** 测试装配：固定能力诊断结论（AC-36 引导块渲染分支） */
export function __setDiagnoseForTest(d: BleCapabilityDiagnosis | null): void {
  testDiagnose = d;
}
