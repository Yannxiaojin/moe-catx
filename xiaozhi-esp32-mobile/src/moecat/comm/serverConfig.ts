/**
 * 服务端地址装配（INV-8：真实端点由装配注入；本模块是装配侧取值单点）。
 * web：缺省 '/api' 相对路径，由 Vite 开发态代理（vite.config.mts /api → :8003 并 strip 前缀）
 *      转发到后端；后端 CORS 全开放，设置面板也可改为绝对地址直连后端。
 * native：需要绝对地址（localhost 仅 iOS 模拟器可用；真机须填电脑局域网 IP）。
 * 两端共用 globalThis 覆盖口（零新增依赖，覆盖在装配层完成）。
 */
import { Platform } from 'react-native';

/** native 缺省地址（真机默认指向后端所在电脑的局域网 IP；iOS 模拟器/同机调可用覆盖口改回 localhost） */
const DEFAULT_NATIVE_BASE_URL = 'http://192.168.1.3:8003';

/** web 缺省地址（相对路径，走 Vite 代理 / 同源反代） */
const DEFAULT_WEB_BASE_URL = '/api';

/** 覆盖口键名（App 装配或设置面板设置：globalThis.__MOECAT_API_BASE_URL__） */
const OVERRIDE_KEY = '__MOECAT_API_BASE_URL__';

/** 服务端 HTTP 基址（统一请求封装 buildUrl 的 baseUrl 入参） */
export function getServerBaseUrl(): string {
  const override = (globalThis as Record<string, unknown>)[OVERRIDE_KEY];
  if (typeof override === 'string' && override.length > 0) {
    return override;
  }
  return Platform.OS === 'web' ? DEFAULT_WEB_BASE_URL : DEFAULT_NATIVE_BASE_URL;
}

/** 用户在设置面板设置的地址存档键（两端共用 AsyncStorage/localStorage） */
export const SERVER_URL_STORAGE_KEY = 'moecat.server_base_url';

/** 默认展示给用户的地址：已有覆盖口用覆盖口，否则用缺省值 */
export function getInitialServerUrl(): string {
  return getServerBaseUrl();
}

/** 写入覆盖口：后续 getServerBaseUrl() 立即返回新值（通道重装由 App 装配层订阅 server 分区驱动） */
export function applyServerBaseUrl(url: string): void {
  (globalThis as Record<string, unknown>)[OVERRIDE_KEY] = url;
}

/** 服务端地址与代理配置分区值（设置面板写入；代理仅真机端生效，Web 端由浏览器发起请求无法配置） */
export interface ServerConfigState {
  /** 服务端 HTTP 基址（如 http://192.168.1.3:8003） */
  baseUrl: string;
  /** 代理主机（空串 = 不使用代理） */
  proxyHost: string;
  /** 代理端口（0 = 不使用代理） */
  proxyPort: number;
  /** 代理认证账号（空串 = 无认证） */
  proxyUsername: string;
  /** 代理认证密码 */
  proxyPassword: string;
}

/** 代理配置存档键（原生端；JSON 串 {host, port}） */
export const PROXY_STORAGE_KEY = 'moecat.server_proxy';

/** 解析用户输入的代理端口（非法/空 → 0 表示不使用代理） */
export function parseProxyPort(raw: string): number {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  const port = Number(trimmed);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return 0;
  }
  return port;
}
