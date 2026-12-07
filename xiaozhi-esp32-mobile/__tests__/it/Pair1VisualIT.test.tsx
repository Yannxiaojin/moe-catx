/**
 * IP-5 / IT-5 Pair1 视觉结构机判（20261207_pair1-visual-align / AC-23）。
 * 真 asset 注册表（pair.device）+ 真 i18n + 真 Pair1Screen，BLE scan 用 sim 桩返回空列表；
 * 只断言结构（资源 id / 编号卡片 / 四段顺序 / 重搜同行），不涉颜色观感。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
jest.mock('../../src/moecat/pairing/api', () => ({
  scan: jest.fn(),
  connect: jest.fn(),
  configure: jest.fn(),
  cancel: jest.fn(),
  status: jest.fn(() => () => undefined),
  scanWifi: jest.fn(),
  currentSsid: jest.fn(() => null),
}));
jest.mock('../../src/moecat/nav/index', () => ({navigateTo: jest.fn(), goBack: jest.fn()}));

import React from 'react';
import {act, create} from 'react-test-renderer';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import '../../src/moecat/i18n/locales/zh';
import '../../src/moecat/assets/registry.entries';
import {asset} from '../../src/moecat/assets/registry';
import {Pair1Screen} from '../../src/moecat/pairing/Pair1Screen';
import {scan} from '../../src/moecat/pairing/api';

const Stack = createNativeStackNavigator();
const mockScan = scan as jest.Mock;

const mounted: any[] = [];

async function screenOf(): Promise<any> {
  let tree: any;
  await act(async () => {
    tree = create(
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="Pair1" component={Pair1Screen} />
        </Stack.Navigator>
      </NavigationContainer>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  mounted.push(tree);
  return tree;
}

function find(tree: any, testID: string): any {
  return tree.root.findAll((n: any) => n.props?.testID === testID)[0];
}

beforeEach(() => {
  mockScan.mockReset();
  mockScan.mockResolvedValue([]);
});

afterEach(() => {
  while (mounted.length) {
    const tree = mounted.pop();
    act(() => { tree.unmount(); });
  }
});

describe('Pair1VisualIT（IP-5 / IT-5）', () => {
  it('AC-23① 设备图节点 source = asset("pair.device")，双环 + 虚线圈齐备', async () => {
    const tree = await screenOf();
    const img = find(tree, 'pair-device-image');
    expect(img).toBeTruthy();
    expect(img.props.source).toEqual(asset('pair.device'));
    expect(find(tree, 'pair1-pulse')).toBeTruthy();
    expect(find(tree, 'pair-device-dashed')).toBeTruthy();
  });

  it('AC-23② 三张编号卡片，序号 1/2/3 + hint1/2/3 文案', async () => {
    const tree = await screenOf();
    for (const n of [1, 2, 3]) expect(find(tree, `pair-step-card-${n}`)).toBeTruthy();
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('用 Type-C 线给小泡泡通电');
    expect(json).toContain('顺时针扭动背后音量开关，直到指示灯闪烁');
    expect(json).toContain('屏幕出现蓝牙图标后，等待设备被搜索到');
  });

  it('AC-23③④ 空态四段顺序 + foundRow 内 foundHeader(count=0) 与 rescan 同行', async () => {
    const tree = await screenOf();
    const json = JSON.stringify(tree.toJSON());
    expect(json).toContain('发现 0 台设备');
    let prev = -1;
    for (const id of ['pair-device-image', 'pair1-status', 'pair-step-card-1', 'pair-found-row', 'pair1-help']) {
      const idx = json.indexOf(`"testID":"${id}"`);
      expect(idx).toBeGreaterThan(prev);
      prev = idx;
    }
    const row = find(tree, 'pair-found-row');
    expect(row.findAll((n: any) => n.props?.testID === 'pair1-rescan').length).toBeGreaterThan(0);
    expect(row.findAll((n: any) => typeof n.props?.children === 'string' && n.props.children.includes('发现 0 台设备')).length).toBeGreaterThan(0);
  });
});
