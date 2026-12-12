/**
 * BLE 扫描与能力门（20261211_ble-native-link · design §6.2 第 2 条）：
 * - 能力门三与＝权限 granted + 蓝牙适配器开 + 原生模块可用（AC-28）——refreshBleCapability()
 *   异步探测并写缓存，bleAvailable() 同步读缓存（既有 __MOECAT_BLE_AVAILABLE__ 注入键保留，零破坏）；
 * - 内部按标准广播名 Xiaozhi-Blufi 过滤（大小写不敏感，AC-30），界面显示友好名 Moe-Cat X（CHK-4）；
 * - Web 环境无原生 BLE 能力时返回空（由 UI 层显示不可用提示，不降级配网通路）。
 */
import type {BleDeviceItem} from '../types';
import {isBleModuleAvailable, probeAdapter, probePermission, requestPermission, scanNative} from './native';

/** 标准 BluFi 广播名（内部过滤口径） */
export const BLUFI_AD_NAME = 'Xiaozhi-Blufi';
/** 界面显示友好名（按原型文案） */
export const DISPLAY_NAME = 'Moe-Cat X';

/** 扫描超时（毫秒） */
export const SCAN_TIMEOUT_MS = 15000;

export interface BleScanSource {
  scan(): Promise<Array<{id: string; name: string; rssi: number; bound?: boolean}>>;
}

/** 平台能力缓存（同步读）：Web 无原生 BLE 时为 false；由 refreshBleCapability 或测试装配写入 */
export function bleAvailable(): boolean {
  return typeof globalThis !== 'undefined' && !!(globalThis as any).__MOECAT_BLE_AVAILABLE__;
}

/** 测试装配：模拟原生 BLE 能力可用/不可用 */
export function setBleAvailableForTest(available: boolean): void {
  (globalThis as any).__MOECAT_BLE_AVAILABLE__ = available;
}

/**
 * 能力门探测（AC-28 三与）：原生模块可用 && 权限 granted && 蓝牙适配器开启。
 * 结果写缓存供 bleAvailable() 同步读；可重复发起（AC-29 不永久静默）。
 */
export async function refreshBleCapability(): Promise<boolean> {
  if (!isBleModuleAvailable()) {
    setBleAvailableForTest(false);
    return false;
  }
  // 权限缺失即发起请求（可重复发起，AC-29「再进可重试」；结论以请求结果为准）
  let perm = await probePermission();
  if (perm !== 'granted') {
    perm = await requestPermission();
  }
  const ok = perm === 'granted' && (await probeAdapter());
  setBleAvailableForTest(ok);
  return ok;
}

/** 真实扫描源（L1 透传）：原始广播名样本，过滤/映射在 scanDevices */
export function nativeScanSource(): BleScanSource {
  return {
    scan: async () => {
      const raw = await scanNative(SCAN_TIMEOUT_MS);
      return raw.map((d) => ({id: d.id, name: d.name, rssi: d.rssi}));
    },
  };
}

/** 按广播名过滤（大小写不敏感）+ 友好名映射 + 超时空数组 */
export async function scanDevices(source: BleScanSource): Promise<BleDeviceItem[]> {
  if (!bleAvailable()) return [];
  // race 余量 +500ms：源内部扫描超时（SCAN_TIMEOUT_MS）优先返回已收集结果，race 兜底防悬挂
  const raw = await Promise.race([
    source.scan(),
    new Promise<Array<{id: string; name: string; rssi: number; bound?: boolean}>>((resolve) =>
      setTimeout(() => resolve([]), SCAN_TIMEOUT_MS + 500),
    ),
  ]);
  const pattern = BLUFI_AD_NAME.toLowerCase();
  return raw
    .filter((d) => (d.name ?? '').toLowerCase() === pattern && !d.bound)
    .sort((a, b) => b.rssi - a.rssi) // RSSI 降序（信号强在前）
    .map((d) => ({id: d.id, name: DISPLAY_NAME, rssi: d.rssi, bound: false}));
}
