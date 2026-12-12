/**
 * 手机侧 Wi-Fi 扫描适配层（moecat-pairing，20261209_wifi-scan-list · design 结论 8/9）。
 * - 数据源＝真机 Android 原生扫描（react-native-wifi-reborn，DEC-1）；Web 走 scanner.web.ts 降级；
 *   iOS 无自由扫描能力（Apple 限制），按 AC-26 降级为 unavailable。
 * - 频段透传不过滤（CHK-4：5G 项可见可点选，选中后由 UI 提示阻断）；同 SSID 去重取最强信号（CHK-3）。
 * - 权限缺失/扫描失败映射 reason，不抛到页面（AC-26）；同一次在途扫描复用 promise（幂等）。
 * - 注入钩子（__xxxForTest）：与生产同构——测试经同一适配层入口切换能力门/权限/扫描源，
 *   不绕过归一/去重/降级映射逻辑；生产路径不调用。
 */
import {PermissionsAndroid, Platform} from 'react-native';
import type {WifiScanItem, WifiScanResult} from '../types';

/** 扫描超时（毫秒）；超时按 failed 降级，不让挂起扫描卡死 UI */
export const WIFI_SCAN_TIMEOUT_MS = 15000;

/** 原始扫描源注入形态：返回未经去重的候选列表 */
export type WifiScanSourceFn = () => Promise<WifiScanItem[]>;

/** 注入态：mode（降级原因）与 source（原始扫描源）二选一生效；均为 null/未设时走生产路径 */
let modeOverride: WifiScanResult['reason'] | null = null;
let sourceOverride: WifiScanSourceFn | null = null;
let inFlight: Promise<WifiScanResult> | null = null;

/** 测试装配：固定降级原因（unavailable/permissionDenied/failed），null 恢复生产路径 */
export function setWifiScanModeForTest(mode: WifiScanResult['reason']): void {
  modeOverride = mode;
}

/** 测试装配：注入原始扫描源（未去重）；null 恢复生产路径 */
export function setWifiScanSourceForTest(source: WifiScanSourceFn | null): void {
  sourceOverride = source;
}

/** 测试装配：清空在途扫描 promise（防止跨用例复用污染） */
export function __resetWifiScanForTest(): void {
  modeOverride = null;
  sourceOverride = null;
  inFlight = null;
}

/**
 * 频段判定（兼容 MHz / kHz 两种口径）：
 * Android WifiManager 返回 kHz（2.4G ≈ 2.4e6、5G ≥ 4.9e6），部分库返回 MHz（2400~6000）。
 * 以 1e4 为分界：大于它按 kHz 口径（5G ≥ 3e6），否则按 MHz 口径（5G ≥ 3e3）。
 */
function bandOf(frequency: number | undefined | null): WifiScanItem['band'] {
  if (!frequency || frequency <= 0) return 'unknown';
  const isFiveG = frequency > 10000 ? frequency >= 3000000 : frequency >= 3000;
  return isFiveG ? '5g' : '2.4g';
}

/** 同名 SSID 去重取最强信号（rssi 数值最大，如 -40 强于 -70）；保持首次出现顺序 */
function dedupeBySsid(items: WifiScanItem[]): WifiScanItem[] {
  const best = new Map<string, WifiScanItem>();
  for (const it of items) {
    const prev = best.get(it.ssid);
    if (!prev || (it.rssi ?? -999) > (prev.rssi ?? -999)) best.set(it.ssid, it);
  }
  return [...best.values()];
}

/** 生产路径：真机 Android 经 react-native-wifi-reborn 扫描；其它平台无自由扫描能力 */
async function scanNative(): Promise<WifiScanResult> {
  if (Platform.OS !== 'android') {
    return {items: [], available: false, reason: 'unavailable'}; // Web 走 scanner.web.ts；iOS 按 AC-26 降级
  }
  try {
    // 动态 import：库为纯原生模块，静态 import 会让 Web/Jest 装配在解析期崩；仅在 Android 生产路径加载
    const mod = (await import('react-native-wifi-reborn')) as any;
    const WifiManager = mod?.default ?? mod;
    const raw = (await Promise.race([
      WifiManager.loadWifiList(),
      new Promise((resolve) => setTimeout(() => resolve(null), WIFI_SCAN_TIMEOUT_MS)),
    ])) as any[] | null;
    if (!raw) return {items: [], available: false, reason: 'failed'};
    // 空结果 + 定位权限已授 → 位置服务关（Android 扫描需定位服务；AC-35 专文案口径）
    if (raw.length === 0) {
      const locGranted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      ).catch(() => false);
      if (locGranted) return {items: [], available: false, reason: 'locationOff'};
    }
    const items: WifiScanItem[] = raw
      .filter((w) => typeof w?.SSID === 'string' && w.SSID.trim().length > 0)
      .map((w) => ({
        ssid: w.SSID,
        band: bandOf(w.frequency),
        rssi: typeof w.level === 'number' ? w.level : null,
        // Android capabilities 形如 '[WPA2-PSK-CCMP]'；空/'[ESS]'/'Open' 视为开放网络
        secure: typeof w.capabilities === 'string' ? w.capabilities !== '' && !/\[ESS\]|Open/i.test(w.capabilities) : null,
      }));
    return {items: dedupeBySsid(items), available: true, reason: null};
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {items: [], available: false, reason: /permission/i.test(msg) ? 'permissionDenied' : 'failed'};
  }
}

/** 测试注入路径：mode 优先（固定降级），其次 source（原始列表 → 归一去重） */
async function scanInjected(): Promise<WifiScanResult | null> {
  if (modeOverride) return {items: [], available: false, reason: modeOverride};
  if (!sourceOverride) return null;
  try {
    const raw = await sourceOverride();
    return {items: dedupeBySsid(raw.filter((w) => w.ssid.trim().length > 0)), available: true, reason: null};
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {items: [], available: false, reason: /permission/i.test(msg) ? 'permissionDenied' : 'failed'};
  }
}

/** 适配层唯一入口：api.scanWifi 透传本函数；同一次在途扫描复用 promise（幂等，防重复扫描请求） */
export async function scanWifiResult(): Promise<WifiScanResult> {
  if (inFlight) return inFlight;
  const job = (async () => {
    const injected = await scanInjected();
    if (injected) return injected;
    return scanNative();
  })();
  inFlight = job;
  try {
    return await job;
  } finally {
    inFlight = null; // 完成后释放，允许重新扫描（重新扫描按钮）
  }
}
