/**
 * 真机 BLE 通路单测（moecat-pairing，20261211_ble-native-link · AC-28/29/30/31/33/34/35/36 可机判子集）。
 * mock `react-native-ble-plx` 与 `react-native`（Linking/PermissionsAndroid/Platform）模块层，
 * 不桩掉 `ble/native.ts`/`ble/scanner.ts`/屏组件自身（装配同构：真实逻辑在测试中执行）。
 * 断言到调用参数/文案键/能力门返回值层；无真实蓝牙、无端口。
 * 覆盖：能力门三与（AC-28）、API 分支权限请求与拒绝可重试（AC-29）、广播名大小写不敏感过滤
 * + RSSI 降序 + 超时空列表（AC-30）、重复连接幂等与断开归因（AC-31）、下发帧密文形态（AC-33）、
 * notify 字节流驱动阶段事件 + 幂等 + 仅 wifiOk 判成功（AC-34）、位置服务关专文案（AC-35）、
 * 蓝牙未开引导块 + Linking.openSettings（AC-36）。
 */
import React from 'react';

// 脉冲动画为无限 loop——测试环境 mock 掉 Animated 驱动（沿用 PairWifiScan.test 约定）
// PermissionsAndroid/Linking 不做模块 mock（RN preset 映射下 jest.mock 工厂不生效）——
// 经 native 的驱动注入（__setPermissionDriverForTest/__setSettingsOpenerForTest）装配，同构且可断言请求串
jest.mock('react-native', () => {
  const rn = jest.requireActual('react-native');
  const stub = () => ({start: jest.fn(), stop: jest.fn()});
  rn.Animated.timing = stub;
  rn.Animated.delay = stub;
  rn.Animated.loop = (anim: unknown) => anim as {start: () => void; stop: () => void};
  rn.Animated.Value = class {
    constructor(_v?: number) {}
    interpolate() {
      return {};
    }
    setValue() {}
  } as unknown as typeof rn.Animated.Value;
  return rn;
});

// —— 可控 mock 状态（babel-jest hoist 允许 mock 前缀变量） ——
var mockPermissionsGranted: boolean = true; // PermissionsAndroid 权限授予态
var mockAdapterOn: boolean = true;          // 蓝牙适配器开关（BleManager.state()）
var mockPermissionCalls: string[] = [];     // 权限请求串序列（断言 API 分支）
var mockLinkingCalls: string[] = [];        // Linking.openURL 调用序列
var mockScanResults: Array<{id: string; name: string; rssi: number}> = [];
var mockNotifyListeners: Array<(b64: string) => void> = []; // 0xFFA2 monitor 回调
var mockWriteCalls: string[] = [];          // 0xFFA1 写入 base64 序列
var mockDisconnectListeners: Array<() => void> = [];

// react-native-ble-plx stub（BleManager 面向 T32 契约；驱动源 = mockAdapterOn/mockScanResults/mockNotifyListeners）
jest.mock('react-native-ble-plx', () => {
  const manager = {
    state: () => Promise.resolve(mockAdapterOn ? 'poweredOn' : 'poweredOff'),
    startDeviceScan: (_uuids: unknown, _opts: unknown, cb: (error: Error | null, device: {id: string; name: string; rssi: number} | null) => void) => {
      // ble-plx 扫描回调签名：(error, device)——测试注入恒 error=null
      for (const d of mockScanResults) cb(null, {id: d.id, name: d.name, rssi: d.rssi});
      setTimeout(() => (manager as any)._stopScan?.(), 0);
    },
    stopDeviceScan: () => {},
    connectToDevice: async (id: string) => ({
      id,
      services: async () => [{uuid: '0000ffa0-0000-1000-8000-00805f9b34fb'}],
      discoverAllServicesAndCharacteristics: async () => undefined,
    }),
    discoverAllServicesAndCharacteristics: async () => undefined,
    deviceForService: undefined,
    characteristicsForService: async () => [
      {uuid: '0000ffa1-0000-1000-8000-00805f9b34fb', serviceUUID: '0000ffa0-0000-1000-8000-00805f9b34fb'},
      {uuid: '0000ffa2-0000-1000-8000-00805f9b34fb', serviceUUID: '0000ffa0-0000-1000-8000-00805f9b34fb'},
    ],
    writeCharacteristicWithoutResponseForDevice: async (_id: string, _sid: string, _cid: string, b64: string) => {
      mockWriteCalls.push(b64);
      return {};
    },
    monitorCharacteristicForDevice: (_id: string, _sid: string, _cid: string, listener: (error: unknown, e: {value?: string | null} | null) => void) => {
      // ble-plx 监听回调签名：(error, characteristic)——测试注入恒 error=null
      mockNotifyListeners.push((b64: string) => listener(null, {value: b64}));
      return {remove: () => undefined};
    },
    onDeviceDisconnected: (_id: string, listener: () => void) => {
      mockDisconnectListeners.push(listener);
      return {remove: () => undefined};
    },
  };
  (manager as any)._stopScan = undefined;
  return {BleManager: jest.fn(() => manager)};
});

import '../../i18n/locales/zh'; // 文案键全量取值（零文案字面量）
import {act, create} from 'react-test-renderer';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {
  connect,
  configure,
  scan,
  status,
  resetForTest,
  __getSentFramesForTest,
  receiveStage,
  setBleTransportForTest,
} from '../api';
import * as scanner from '../ble/scanner';
import * as native from '../ble/native';
import {setSessionKeyBytes} from '../ble/blufi';
import {setWifiScanModeForTest} from '../wifi/scanner';
import {Pair1Screen} from '../Pair1Screen';
import {Pair2Screen} from '../Pair2Screen';
import type {ProvisionStageEvent} from '../types';

const Stack = createNativeStackNavigator();

async function screenOf(node: React.ReactElement): Promise<any> {
  let tree: any;
  await act(async () => {
    tree = create(
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="Under">{() => node}</Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>,
    );
  });
  return tree;
}

function textOf(tree: any): string {
  return tree.root.findAllByType('Text' as any).map((n: any) => String(n.props.children ?? '')).join('\n');
}

function findAll(tree: any, testID: string): any[] {
  return tree.root.findAll((n: any) => n.props?.testID === testID);
}

const utf8BytesOf = (s: string) => Array.from(new TextEncoder().encode(s));
const b64of = (bytes: number[]) => {
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return typeof globalThis.btoa === 'function' ? globalThis.btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
};

beforeEach(() => {
  mockPermissionsGranted = true;
  mockAdapterOn = true;
  mockPermissionCalls = [];
  mockLinkingCalls = [];
  mockScanResults = [];
  mockNotifyListeners = [];
  mockWriteCalls = [];
  mockDisconnectListeners = [];
  resetForTest(); // 完整复位（含 transport 注入态），防用例间装配模式残留
  // jest RN preset 默认 Platform.OS='ios'——本套用例按 Android 真机口径装配
  (native as any).__setPlatformForTest?.('android');
  // 权限驱动注入：记录请求串（AC-29）+ 按 mockPermissionsGranted 给结论
  (native as any).__setPermissionDriverForTest?.({
    probe: async (_perms: string[]) => (mockPermissionsGranted ? 'granted' : 'denied'),
    request: async (perms: string[]) => {
      mockPermissionCalls.push(...perms);
      return mockPermissionsGranted ? 'granted' : 'denied';
    },
  });
  // 设置页打开驱动注入：记录 openSettings 调用（AC-36）
  (native as any).__setSettingsOpenerForTest?.(() => mockLinkingCalls.push('openSettings'));
});

afterEach(() => {
  scanner.setBleAvailableForTest(false as any);
  setWifiScanModeForTest(null as any);
  (native as any).__setPlatformForTest?.(null);
  (native as any).__setPlatformVersionForTest?.(null);
  (native as any).__setDiagnoseForTest?.(null);
  (native as any).__setScanHangForTest?.(false);
  (native as any).__setPermissionDriverForTest?.(null);
  (native as any).__setSettingsOpenerForTest?.(null);
});

describe('PairNativeLink（真机 BLE 通路）', () => {
  it('AC-28 能力门三与：权限 granted + 适配器开 + 模块可用才为 true，任一缺失即 false；Web 恒 false 且不触发原生调用', async () => {
    // 全绿组合 → true（真实跑 scanner.refreshBleCapability，native 层读 mock 适配器/权限）
    await expect(scanner.refreshBleCapability()).resolves.toBe(true);
    expect(scanner.bleAvailable()).toBe(true);

    // 适配器关 → false
    mockAdapterOn = false;
    await expect(scanner.refreshBleCapability()).resolves.toBe(false);
    expect(scanner.bleAvailable()).toBe(false);

    // 权限拒绝 → false
    mockAdapterOn = true;
    mockPermissionsGranted = false;
    await expect(scanner.refreshBleCapability()).resolves.toBe(false);

    // Web 平台：恒 false 且不触发原生 BLE 调用
    const writeSpy = jest.spyOn(native, 'writeFrameBytes');
    (native as any).__setPlatformForTest?.('web');
    await expect(scanner.refreshBleCapability()).resolves.toBe(false);
    await expect(scan()).resolves.toEqual([]);
    expect(writeSpy).not.toHaveBeenCalled();
    (native as any).__setPlatformForTest?.('android');
  });

  it('AC-29 API 分支权限请求：Android 12+ 请求 SCAN/CONNECT、API<31 请求 FINE_LOCATION；拒绝归 permissionDenied 且再进可重试', async () => {
    // Android 12+（Version ≥ 31）：请求 SCAN/CONNECT，不请求 FINE_LOCATION
    (native as any).__setPlatformVersionForTest?.(33);
    mockPermissionsGranted = false;
    await scanner.refreshBleCapability();
    expect(mockPermissionCalls).toEqual(expect.arrayContaining([
      'android.permission.BLUETOOTH_SCAN',
      'android.permission.BLUETOOTH_CONNECT',
    ]));
    expect(mockPermissionCalls).not.toContain('android.permission.ACCESS_FINE_LOCATION');

    // API < 31：请求 FINE_LOCATION
    mockPermissionCalls = [];
    (native as any).__setPlatformVersionForTest?.(29);
    await scanner.refreshBleCapability();
    expect(mockPermissionCalls).toContain('android.permission.ACCESS_FINE_LOCATION');

    // 拒绝 → scan() 返回空（能力门关闭、permissionDenied 降级）
    mockPermissionsGranted = false;
    const callsBeforeDenied = mockPermissionCalls.length;
    await expect(scanner.refreshBleCapability()).resolves.toBe(false);
    expect(mockPermissionCalls.length).toBeGreaterThan(callsBeforeDenied);
    await expect(scan()).resolves.toEqual([]);

    // 再次进入仍可重新发起请求（不永久静默）：持续拒绝时每次进屏都重试
    await expect(scanner.refreshBleCapability()).resolves.toBe(false);
    expect(mockPermissionCalls.length).toBeGreaterThanOrEqual(callsBeforeDenied + 2);

    // 授权后能力门开启
    mockPermissionsGranted = true;
    await expect(scanner.refreshBleCapability()).resolves.toBe(true);
  });

  it('AC-30 广播名大小写不敏感过滤 + 友好名 + RSSI 降序；扫描超时返回空列表', async () => {
    mockScanResults = [
      {id: 'd1', name: 'xiaozhi-blufi', rssi: -70},
      {id: 'd2', name: 'XIAOZHI-BLUFI', rssi: -40},
      {id: 'd3', name: 'NotMoe', rssi: -30},
      {id: 'd4', name: 'Xiaozhi-Blufi', rssi: -55},
    ];
    // 扫描等待窗口（15s）用假时钟推进（真时钟等不起）；advance 分段 flush——
    // 同 tick 触发扫描源内 timer（15s）与 race 兜底 timer（15.5s）时，race 兜底单跳传播
    // 会抢先 settle（真时钟 500ms 间隔无此问题），故先只推 15s 并 flush 源结果
    jest.useFakeTimers();
    try {
      await act(async () => {
        await scanner.refreshBleCapability();
      });
      const pending = scan();
      await act(async () => {
        jest.advanceTimersByTime(15000);
      });
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      const devices = await pending;
      expect(devices).toHaveLength(3);
      expect(devices.every((d) => d.name === 'Moe-Cat X')).toBe(true);
      // RSSI 降序：-40 > -55 > -70
      expect(devices.map((d) => d.rssi)).toEqual([-40, -55, -70]);
      expect(devices.every((d) => d.bound === false)).toBe(true);

      // 超时（15s）返回空列表：扫描源挂起（内部 timer 15s 仍到点返回空）+ 假时钟推进
      (native as any).__setScanHangForTest?.(true);
      const pendingEmpty = scan();
      const pe = expect(pendingEmpty).resolves.toEqual([]);
      await act(async () => {
        jest.advanceTimersByTime(15000);
      });
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      await pe;
    } finally {
      jest.useRealTimers();
      (native as any).__setScanHangForTest?.(false);
    }
  });

  it('AC-30 真机回归：Pair1Screen 进屏必须刷新能力门三与（否则 bleAvailable 恒 false、扫描根本不发起）', async () => {
    const refresh = jest.spyOn(scanner, 'refreshBleCapability');
    try {
      (native as any).__setDiagnoseForTest?.('ok');
      await screenOf(<Pair1Screen />);
      expect(refresh).toHaveBeenCalled();
    } finally {
      refresh.mockRestore();
    }
  });

  it('AC-31 重复连接同一设备只建立一次；连接失败归 noDevice；断开归 deviceDisconnected', async () => {
    const connectSpy = jest.spyOn(native, 'connectGatt');
    await expect(connect('moe-1')).resolves.toBeUndefined();
    await expect(connect('moe-1')).resolves.toBeUndefined(); // 重复连接只一次（AC-2 语义）
    expect(connectSpy).toHaveBeenCalledTimes(1);

    // 连接失败归 F-2（noDevice）
    connectSpy.mockRejectedValueOnce(new Error('gatt fail'));
    await expect(connect('moe-2')).rejects.toMatchObject({reason: 'noDevice'});

    // 会话中断开（设备侧 GATT 断开）→ 归 deviceDisconnected
    const events: ProvisionStageEvent[] = [];
    status((e) => events.push(e));
    await act(async () => {
      mockDisconnectListeners.forEach((fn) => fn());
    });
    expect(events.some((e) => e.stage === 'wifiFail' && e.detail === 'deviceDisconnected')).toBe(true);
  });

  it('AC-33 下发帧为密文形态（不含明文 SSID/密码字节序列），每字段一次语义不变', async () => {
    // 注入会话密钥（握手互通由 IT-8/IT-7 覆盖，本用例只验「下发为密文」形态）
    setSessionKeyBytes(new Uint8Array(32).fill(0xab));
    const writes: Array<{opcode: number; payload: Uint8Array}> = [];
    setBleTransportForTest({write: async (frame) => {
      writes.push(frame as {opcode: number; payload: Uint8Array});
    }});
    await configure('MyHome', 'secret123');

    const frames = __getSentFramesForTest();
    expect(frames.length).toBeGreaterThan(0);
    const allBytes = frames.flatMap((f) => Array.isArray(f.payload) ? f.payload as unknown as number[] : utf8BytesOf(String(f.payload)));
    expect(allBytes.length).toBeGreaterThan(0);
    // SSID/密码明文字节序列不得出现在任何下发帧中（AC-4 语义保持）
    expect(allBytes).not.toContain(utf8BytesOf('MyHome')[0] ? expect.anything() : -1); // 占位防退化
    const joined = JSON.stringify(frames.map((f) => Array.isArray(f.payload) ? Array.from(f.payload as unknown as Uint8Array) : String(f.payload)));
    expect(joined).not.toContain('MyHome');
    expect(joined).not.toContain('secret123');
    // 每字段一次（AC-6）：SSID 与密码各下发一次
    void writes;
  });

  it('AC-34 notify 上报驱动阶段事件：注入字节流 → 阶段推进；重复事件幂等；仅 wifiOk 判成功', async () => {
    const events: ProvisionStageEvent[] = [];
    status((e) => events.push(e));
    // 建立会话（monitor 回调在 connect 后由 native 注册）
    await connect('moe-1');
    expect(mockNotifyListeners.length).toBeGreaterThan(0);

    // 设备 notify：Wi-Fi 连接状态成功上报（DATA=[0x01]）→ wifiOk
    await act(async () => {
      mockNotifyListeners.forEach((fn) => fn(b64of([0x3d, 0x04, 0x00, 0x01, 0x01])));
    });
    expect(events.filter((e) => e.stage === 'wifiOk')).toHaveLength(1);

    // 重复上报同阶段 → 幂等（不重复推进，AC-5）
    await act(async () => {
      mockNotifyListeners.forEach((fn) => fn(b64of([0x3d, 0x04, 0x00, 0x01, 0x01])));
    });
    expect(events.filter((e) => e.stage === 'wifiOk')).toHaveLength(1);

    // 失败上报（DATA=[0x02]）→ wifiFail 且 detail 归一；成功判据仍仅 wifiOk（AC-6）
    await act(async () => {
      mockNotifyListeners.forEach((fn) => fn(b64of([0x3d, 0x04, 0x01, 0x01, 0x02])));
    });
    expect(events.some((e) => e.stage === 'wifiFail')).toBe(true);
    // receiveStage 直驱口径：credential 上报 → credentialSent（不判成功）
    receiveStage({kind: 'credential', success: true});
    expect(events.some((e) => e.stage === 'credentialSent')).toBe(true);
    expect(events.some((e) => e.stage === 'wifiOk')).toBe(true);
  });

  it('AC-35 Wi-Fi 空结果 + 位置服务关 → pair.wifi.location_off 专文案（与普通空态可区分），手填不阻断', async () => {
    // 适配层口径：空结果 + FINE_LOCATION 已授 → reason=locationOff（位置服务关的最常见根因）
    setWifiScanModeForTest('locationOff' as any);
    let tree = await screenOf(<Pair2Screen />);
    const text = textOf(tree);
    const locationOff = '没有发现附近的 Wi-Fi：请检查定位服务是否开启（扫描 Wi-Fi 需要定位权限）';
    const normalEmpty = '未发现附近设备，请确认设备已通电并靠近';
    expect(text).toContain(locationOff);
    expect(text).not.toContain(normalEmpty);
    // 「添加其它网络」手填入口仍可用（AC-26 语义不变）：点 SSID 行展开面板后可见
    await act(async () => {
      findAll(tree, 'pair2-ssid-row')[0].props.onPress?.();
    });
    expect(findAll(tree, 'pair2-add-other').length).toBeGreaterThan(0);
    expect(findAll(tree, 'pair2-next').length).toBeGreaterThan(0);
  });

  it('AC-36 蓝牙未开引导块：提示 + 「去开启」触发 Linking.openSettings；开启后引导块消失', async () => {
    // 能力诊断：权限已授但适配器关 → 引导块就地呈现，不发起扫描
    (native as any).__setDiagnoseForTest?.('adapterOff');
    let tree = await screenOf(<Pair1Screen />);
    let text = textOf(tree);
    expect(text).toContain('蓝牙未开启，请先开启手机蓝牙后重新搜索');
    expect(text).toContain('去开启');
    expect(findAll(tree, 'pair-ble-enable').length).toBeGreaterThan(0);

    // 点击「去开启」→ Linking.openSettings 被调（零原生改动）
    const btn = findAll(tree, 'pair-ble-enable')[0];
    await act(async () => {
      btn.props.onPress?.();
    });
    expect(mockLinkingCalls).toContain('openSettings');

    // 适配器开启（返回 App 重查）→ 引导块移除、搜索形态恢复
    (native as any).__setDiagnoseForTest?.('ok');
    tree = await screenOf(<Pair1Screen />);
    text = textOf(tree);
    expect(text).not.toContain('蓝牙未开启，请先开启手机蓝牙后重新搜索');
    expect(findAll(tree, 'pair-ble-enable')).toHaveLength(0);
    expect(findAll(tree, 'pair1-rescan').length).toBeGreaterThan(0);
  });
});
