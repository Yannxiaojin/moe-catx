/**
 * 原生网络代理配置桥接（真机调试用）。
 *
 * 背景：React Native 的 `fetch` 在 Android 上走 OkHttp，JS 层无法给 fetch 设置代理，
 * 必须经原生层注入。本模块把代理配置交给原生（ProxyModule），
 * 原生用**动态 ProxySelector** 承载——改配置后立即对后续请求生效，无需重启 App。
 *
 * 降级口径：Web 端无原生模块（走 /api 代理）、原生模块不可用时静默跳过（代理不生效但不影响其它功能）。
 */
import { NativeModules, Platform } from 'react-native';

interface ProxyNativeModule {
  /** 设置代理（host/port 为空串或 null 时表示清除代理） */
  setProxy(host: string | null, port: number | null): Promise<boolean>;
  /** 读取当前代理配置 */
  getProxy(): Promise<{ host: string | null; port: number | null }>;
}

const nativeProxy: ProxyNativeModule | undefined = NativeModules.ProxyModule as ProxyNativeModule | undefined;

/** 原生代理能力是否可用（Web 端恒不可用） */
export function isProxySupported(): boolean {
  return Platform.OS !== 'web' && typeof nativeProxy?.setProxy === 'function';
}

/**
 * 应用代理配置：host 为空或 port 非法时视为「不使用代理」。
 * 返回是否真正生效（不可用时返回 false，调用方可据此提示）。
 */
export async function applyProxy(host: string, port: number | null): Promise<boolean> {
  if (!isProxySupported()) {
    return false;
  }
  const trimmed = host.trim();
  if (trimmed.length === 0 || port === null || port <= 0 || port > 65535) {
    await nativeProxy?.setProxy(null, null);
    return true;
  }
  try {
    await nativeProxy?.setProxy(trimmed, port);
    return true;
  } catch {
    return false;
  }
}

/** 读取当前代理配置（不可用时返回空） */
export async function readProxy(): Promise<{ host: string | null; port: number | null }> {
  if (!isProxySupported() || typeof nativeProxy?.getProxy !== 'function') {
    return { host: null, port: null };
  }
  try {
    return await nativeProxy.getProxy();
  } catch {
    return { host: null, port: null };
  }
}
