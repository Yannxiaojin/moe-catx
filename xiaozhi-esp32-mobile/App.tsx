/**
 * 小智移动端 — React Native 入口（Moe-Cat 外壳，20261102_moecat-shell 根入口替换）。
 *
 * 〔第 12 轮定稿后〕应用根入口为 MoeCatApp（Store → LaunchGate → Comm → 导航容器）：
 * - 旧小智界面已物理删除（2026-11-14 用户裁定：旧屏、旧组件、旧服务封装、主题兼容层及其旧单测全部移除），
 *   应用仅存 Moe-Cat 外壳（AC-24/AC-26），旧入口不得回流（AC-25/INV-7）。
 * - 主界面是否挂载由可注册的启动守卫链决定（零守卫直进主界面，AC-24；登录守卫归 20261103_moecat-auth）。
 * - 通信装配：模块装配期安装 net 通道（HTTP 上行 → 服务端 :8003，下行 app WS → /xiaozhi/app/ws）；
 *   Provider 挂载保留该通道不覆盖。
 * - 状态栏前景浅色，背景取自主题唯一取值表（AC-11；不写色值字面量——经 tokens.bg 键）。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MoeCatApp, themeValues, createChannel, installChannel, store, registerSlice } from './src/moecat/index';
import type { ChannelOptions } from './src/moecat/comm/types';
import {
  applyServerBaseUrl,
  getInitialServerUrl,
  getServerBaseUrl,
  PROXY_STORAGE_KEY,
  SERVER_URL_STORAGE_KEY,
} from './src/moecat/comm/serverConfig';
import type { ServerConfigState } from './src/moecat/comm/serverConfig';
import { applyProxy } from './src/moecat/comm/proxy';
import { getAuthToken } from './src/moecat/comm/authToken';
import { assembleSessionPersistence } from './src/moecat/auth/index';
import { assembleTimezonePersistence } from './src/moecat/me/timezone';
// 装配登记：moecat-auth 在模块装配期注册 session 分区与登录守卫（20261103_moecat-auth）
import './src/moecat/auth';

// 服务端地址与代理配置分区（设置面板写入 → 写穿 AsyncStorage → 订阅重装通道 / 应用代理）。
try {
  registerSlice<ServerConfigState>({
    id: 'server',
    initial: { baseUrl: getInitialServerUrl(), proxyHost: '', proxyPort: 0, proxyUsername: '', proxyPassword: '' },
    owner: 'runtime-server-config',
  });
} catch {
  // 已注册——容忍（热重载/测试先行）
}

/**
 * 服务端配置持久化装配：写穿 + 水合（两端共用；Web 端 AsyncStorage 落 localStorage）。
 * 代理配置同步到原生（动态 ProxySelector + proxyAuthenticator，改动即时生效；Web 端 applyProxy 降级为 no-op）。
 */
function assembleServerPersistence(): void {
  let first = true;
  store.subscribe('server', () => {
    const { baseUrl, proxyHost, proxyPort, proxyUsername, proxyPassword } = store.read<ServerConfigState>('server');
    applyServerBaseUrl(baseUrl);
    // 代理变更即时下发原生（凭据随代理一并下发；原生 407 时动态附加 Basic 认证）
    void applyProxy(proxyHost, proxyPort > 0 ? proxyPort : null, proxyUsername, proxyPassword);
    if (first) {
      first = false;
      return;
    }
    void AsyncStorage.setItem(SERVER_URL_STORAGE_KEY, baseUrl);
    void AsyncStorage.setItem(
      PROXY_STORAGE_KEY,
      JSON.stringify({ host: proxyHost, port: proxyPort, username: proxyUsername, password: proxyPassword }),
    );
  });
  void (async () => {
    try {
      const raw = await AsyncStorage.getItem(SERVER_URL_STORAGE_KEY);
      if (raw && raw.length > 0) {
        store.write('server', { baseUrl: raw });
      }
    } catch {
      // 存档损坏/不可用 → 保持缺省地址
    }
    try {
      const rawProxy = await AsyncStorage.getItem(PROXY_STORAGE_KEY);
      if (rawProxy && rawProxy.length > 0) {
        const parsed = JSON.parse(rawProxy) as { host?: unknown; port?: unknown; username?: unknown; password?: unknown };
        const host = typeof parsed.host === 'string' ? parsed.host : '';
        const port = typeof parsed.port === 'number' ? parsed.port : 0;
        const username = typeof parsed.username === 'string' ? parsed.username : '';
        const password = typeof parsed.password === 'string' ? parsed.password : '';
        store.write('server', { proxyHost: host, proxyPort: port, proxyUsername: username, proxyPassword: password });
      }
    } catch {
      // 代理存档损坏 → 保持不使用代理
    }
  })();
}

// 会话本地持久化装配（2026-11-07 用户裁定：token 落本地、重启恢复登录态）——写穿 + 水合。
assembleSessionPersistence();
// 时区设置本地持久化装配（20261114_device-timezone：timezone 分区 persist 'async' 适配器）。
assembleTimezonePersistence();
// 服务端地址持久化装配（登录页输入框可改真机后端地址）。
assembleServerPersistence();

/**
 * 由 HTTP 基址推导 app WS 地址（server-api.md §3 的 /xiaozhi/app/ws）。
 * Web 走 Vite 的 /api 代理（同源 ws/wss），原生端由真实 HTTP 基址换 scheme。
 */
export function resolveAppWsUrl(): string {
  const base = getServerBaseUrl();
  if (base.startsWith('/')) {
    const loc = (globalThis as Record<string, unknown>).location as
      | { host?: string; protocol?: string }
      | undefined;
    if (!loc || typeof loc.host !== 'string' || loc.host.length === 0) {
      return '';
    }
    const scheme = loc.protocol === 'https:' ? 'wss' : 'ws';
    return `${scheme}://${loc.host}${base}/xiaozhi/app/ws`;
  }
  return base.replace(/^http/, 'ws') + '/xiaozhi/app/ws';
}

/** 生产 net 装配选项：真实 HTTP 基址 + 下行 app WS + 真实登录态（INV-8 / AC-1 / AC-5）。 */
export function buildNetChannelOptions(): ChannelOptions {
  const authToken = getAuthToken();
  return {
    http: { baseUrl: getServerBaseUrl() },
    ws: {
      url: resolveAppWsUrl(),
      ...(authToken ? { authToken } : {}),
    },
  };
}

function installNetChannel(): void {
  installChannel(createChannel('net', buildNetChannelOptions()));
}

installNetChannel();

// 登录 / 退出 / 会话水合后首帧认证必须用最新真实 JWT：token 变化才重装配下行 WS，
// 避免打断既有连接；HTTP 侧的 Bearer 头由统一请求封装每次现取，不依赖此处快照。
let installedAuthToken = getAuthToken();
store.subscribe('session', () => {
  const token = getAuthToken();
  if (token === installedAuthToken) {
    return;
  }
  installedAuthToken = token;
  installNetChannel();
});

// 服务端地址变化后重装通道：createRequestChannel 装配期闭包捕获 baseUrl，
// 且下行 WS 地址也由基址推导——地址变更必须重建通道才生效。
let installedBaseUrl = getServerBaseUrl();
store.subscribe('server', () => {
  const { baseUrl } = store.read<ServerConfigState>('server');
  if (baseUrl === installedBaseUrl) {
    return;
  }
  installedBaseUrl = baseUrl;
  installNetChannel();
});

const styles = StyleSheet.create({
  provider: { flex: 1 },
});

function App(): React.JSX.Element {
  return (
    <SafeAreaProvider style={styles.provider}>
      <StatusBar barStyle="light-content" backgroundColor={themeValues.bg} />
      <MoeCatApp />
    </SafeAreaProvider>
  );
}

export default App;
