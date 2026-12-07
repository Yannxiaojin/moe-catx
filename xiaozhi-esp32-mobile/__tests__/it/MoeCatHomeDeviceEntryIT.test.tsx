/**
 * IP-6 / IT-6 首页设备快捷入口 + 404 虚线添加卡集成测试（20261204_home-entry-pairing）。
 * 真装配 MoeCatApp（helpers/it-utils 同构链：Store → Gate → Comm(sim) → Navigator），
 * 台账两态经真实 devices 分区预置，不桩 navigateTo：
 * ① 空台账两处入口 → Pair1（零请求、不调 helper）；
 * ② 非空台账顶部入口 → helper 分发 DeviceDetail。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {registerDevicesSlice, applyServerList} from '../../src/moecat/device/store';
import {installSimChannel, mountApp, resetAllRegistries, act, unmountAllTrees} from '../helpers/it-utils';
import type {SimPushHandle} from '../../src/moecat/comm/channel/sim';

let push: SimPushHandle;

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  resetAllRegistries();
  registerDevicesSlice();
  push = installSimChannel();
  void push;
});

afterEach(() => {
  unmountAllTrees();
  (console.warn as jest.Mock).mockRestore();
  (console.error as jest.Mock).mockRestore();
});

async function flush(ms = 250): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function press(tree: any, testID: string): void {
  const node = tree.root.findAll((n: any) => n.props?.testID === testID)[0];
  expect(node).toBeTruthy();
  act(() => {
    node.props.onPress();
  });
}

describe('MoeCatHomeDeviceEntryIT（IP-6 / IT-6）', () => {
  it('AC-6/AC-36 台账空：顶部入口与 404 虚线卡同呈，停留首页无自动跳转', async () => {
    applyServerList([]);
    const root = await mountApp();
    await flush();
    expect(root.root.findAll((n: any) => n.props?.testID === 'home-device-entry').length).toBeGreaterThan(0);
    expect(root.root.findAll((n: any) => n.props?.testID === 'home-add-device').length).toBeGreaterThan(0);
    expect(root.root.findAll((n: any) => n.props?.testID === 'pair1-screen').length).toBe(0);
  });

  it('AC-6 台账空点顶部入口 → Pair1 配网向导（不落 DeviceRegister）', async () => {
    applyServerList([]);
    const root = await mountApp();
    await flush();
    press(root, 'home-device-entry');
    await flush();
    expect(root.root.findAll((n: any) => n.props?.testID === 'pair1-screen').length).toBeGreaterThan(0);
    expect(root.root.findAll((n: any) => n.props?.testID === 'device-register-screen').length).toBe(0);
  });

  it('AC-6 台账空点 404 虚线添加卡 → Pair1 配网向导', async () => {
    applyServerList([]);
    const root = await mountApp();
    await flush();
    press(root, 'home-add-device');
    await flush();
    expect(root.root.findAll((n: any) => n.props?.testID === 'pair1-screen').length).toBeGreaterThan(0);
  });

  it('AC-37 台账非空点顶部入口 → helper 分发 DeviceDetail（非空路径零回退）', async () => {
    applyServerList([{id: 'd1', name: '测试设备', isDefault: true, status: 'online'}]);
    const root = await mountApp();
    await flush();
    expect(root.root.findAll((n: any) => n.props?.testID === 'home-add-device').length).toBe(0);
    press(root, 'home-device-entry');
    await flush(400);
    expect(root.root.findAll((n: any) => n.props?.testID === 'device-detail-screen').length).toBeGreaterThan(0);
  });
});
