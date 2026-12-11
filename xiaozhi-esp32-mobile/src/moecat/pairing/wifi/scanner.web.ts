/**
 * Wi-Fi 扫描适配层 Web 降级实现（20261209_wifi-scan-list · design 结论 8 / DEC-2）。
 * 浏览器安全模型禁止网页扫描周边 Wi-Fi——固定返回 unavailable（AC-26），
 * UI 降级为「添加其它网络」手填，不提供 Web 虚拟扫描。API 与 scanner.ts 完全同签名。
 */
import type {WifiScanResult} from '../types';

export const WIFI_SCAN_TIMEOUT_MS = 15000;
export type WifiScanSourceFn = () => Promise<import('../types').WifiScanItem[]>;

/** Web 固定能力门关闭：available=false + reason='unavailable'（零色值/零文案在 UI 层） */
export async function scanWifiResult(): Promise<WifiScanResult> {
  return {items: [], available: false, reason: 'unavailable'};
}

/** 测试装配钩子（Web 构建不跑 jest；保留同签名以对齐跨平台 import 面） */
export function setWifiScanModeForTest(_mode: WifiScanResult['reason']): void {
  /* Web 固定 unavailable，无模式可切换 */
}
export function setWifiScanSourceForTest(_source: WifiScanSourceFn | null): void {
  /* 同上 */
}
export function __resetWifiScanForTest(): void {
  /* 同上 */
}
