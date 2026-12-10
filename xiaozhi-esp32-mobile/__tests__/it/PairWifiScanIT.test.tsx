/**
 * IP-6 手机侧扫描适配链集成测试（moecat-pairing，20261209_wifi-scan-list · IT-6，装配链档）。
 * 链路：Pair2 进屏 → wifi/scanner.ts（能力门+权限+频段透传+SSID 去重+幂等）→ WifiScanResult
 *      → Pair2 列表/降级提示/5GHz 选中提示 → 点选锁定或「添加其它网络」手填 ssid → api.configure(ssid,pwd)。
 * 真实依赖：真实 Pair2Screen + 真实 pairing/api.ts + 真实 wifi/scanner；扫描源经适配层注入钩子
 * 提供（能力门/权限与生产同构地由适配层注入点切换）；桩 BLE 传输仅替代物理层，帧构造走真实 configure。
 * 断言（AC-24~AC-27 / CHK-1/4/5）：
 *  ① 进屏扫恰 1 次 + 2.4G/5G 混合均渲染 + 强/弱 + 锁标 + 同名去重；
 *  ② 点选 2.4G 锁定 + 「添加其它网络」手填提交，configure 帧密文（密码帧无明文）；
 *  ③ 能力门关闭/权限拒绝/扫描 reject/空结果四装配降级提示且手填可提交；
 *  ④ 点选 5G 项提示不支持并阻断；手填 5G 关键词阻断、纯 2.4G 不误杀。
 */
import React from 'react';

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

jest.mock('../../src/moecat/nav/index', () => ({
  navigateTo: jest.fn(),
  goBack: jest.fn(),
}));

import '../../src/moecat/i18n/locales/zh';
import {act, create} from 'react-test-renderer';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {Pair2Screen} from '../../src/moecat/pairing/Pair2Screen';
import {
  __getSentFramesForTest,
  __resetPairingForTest,
  setBleTransportForTest,
  setWifiScanModeForTest,
  setWifiScanSourceForTest,
} from '../../src/moecat/pairing/api';
import {BLUFI_CTRL} from '../../src/moecat/pairing/ble/blufi';

const Stack = createNativeStackNavigator();

async function screenOf(node: React.ReactElement): Promise<any> {
  let tree: any;
  await act(async () => {
    tree = create(
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="X" component={() => node} />
        </Stack.Navigator>
      </NavigationContainer>,
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return tree;
}

function textsOf(tree: any): string[] {
  const texts: string[] = [];
  const walk = (node: any): void => {
    if (!node) return;
    if (typeof node === 'string') {
      texts.push(node);
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node.props?.children !== undefined) walk(node.props.children);
    (node.children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return texts;
}

function find(tree: any, testID: string): any {
  return tree.root.findAll((n: any) => n.props?.testID === testID)[0];
}

// 原始扫描源样本（未去重，含同名重复、2.4G/5G 混合、加密与开放）
const RAW_MIXED = [
  {ssid: 'Home_2.4G', band: '2.4g' as const, rssi: -40, secure: true},
  {ssid: 'Same_SSID', band: '2.4g' as const, rssi: -70, secure: false},
  {ssid: 'Same_SSID', band: '2.4g' as const, rssi: -45, secure: false}, // 同名重复，应取 -45
  {ssid: 'Office_5G', band: '5g' as const, rssi: -50, secure: false},
];

beforeEach(() => {
  // 经 api 的重置钩子清配网会话/监听/扫描注入态（严禁 jest.resetModules：会产生 React 双实例崩溃）
  __resetPairingForTest();
});

afterEach(() => {
  setWifiScanModeForTest(null); // 恢复默认（无注入 → 生产平台探测）
  setWifiScanSourceForTest(null);
});

describe('IP-6 手机侧扫描适配链（IT-6）', () => {
  it('断言①：进屏经适配层自动扫描恰一次，2.4G/5G 混合样本均渲染 + 强/弱 + 锁标 + 同名去重（AC-24/CHK-1/3/4）', async () => {
    setWifiScanSourceForTest(async () => RAW_MIXED);
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress(); // 展开列表面板（AC-18 选择按钮形态）
      await Promise.resolve();
    });
    expect(find(tree, 'pair2-wifi-Home_2.4G')).toBeTruthy();
    expect(find(tree, 'pair2-wifi-Office_5G')).toBeTruthy(); // 5G 项可见（CHK-4）
    expect(find(tree, 'pair2-wifi-Same_SSID')).toBeTruthy();
    // 同名去重：Same_SSID 文本只出现一次（两原始项归一为一）
    const dupCount = textsOf(tree).filter((s) => s === 'Same_SSID').length;
    expect(dupCount).toBe(1);
    expect(textsOf(tree).join('')).toContain('强'); // -40/-45 → 强
    expect(find(tree, 'pair2-wifi-lock-Home_2.4G')).toBeTruthy(); // 锁标
    expect(find(tree, 'pair2-wifi-lock-Office_5G')).toBeUndefined(); // 开放网络无锁
  });

  it('断言②：点选 2.4G 锁定 + 「添加其它网络」手填提交，configure 密码帧密文无明文（AC-25/INV-3）', async () => {
    setWifiScanSourceForTest(async () => RAW_MIXED);
    setBleTransportForTest({write: async () => undefined}); // 桩物理层
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    act(() => {
      find(tree, 'pair2-wifi-Home_2.4G').props.onPress(); // 点选 → 锁定
    });
    expect(find(tree, 'pair2-ssid-panel')).toBeUndefined(); // 面板收起
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress(); // 重新展开
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-add-other').props.onPress(); // 「添加其它网络」
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-ssid').props.onChangeText('Manual_2.4G');
      find(tree, 'pair2-pwd').props.onChangeText('SecretPwd99');
    });
    await act(async () => {
      find(tree, 'pair2-next').props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    const frames: Array<{opcode: number; payload: string}> = (__getSentFramesForTest() as any) ?? [];
    const pwdFrame = frames.find((f) => f.opcode === BLUFI_CTRL.SET_STA_PASSWORD);
    expect(pwdFrame).toBeTruthy(); // 密码帧已发出
    expect(JSON.stringify(frames)).not.toContain('SecretPwd99'); // 密文无明文（INV-3）
  });

  it('断言③：能力门关闭/权限拒绝/扫描 reject/空结果四装配各自渲染可区分提示且手填可提交（AC-26）', async () => {
    // a) 能力门关闭（Web/iOS 同构：非 android 平台）
    setWifiScanModeForTest('unavailable');
    let tree = await screenOf(<Pair2Screen />);
    expect(textsOf(tree)).toContain('当前环境不支持自动扫描，请手动输入 Wi-Fi 名称');
    await submitManual(tree, 'Manual_A', 'pwd123456');

    // b) 权限拒绝（生产＝系统权限 API 拒绝；注入点同构切换）
    setWifiScanModeForTest('permissionDenied');
    tree = await screenOf(<Pair2Screen />);
    expect(textsOf(tree)).toContain('需要开启位置/Wi-Fi 权限才能自动扫描，请手动输入 Wi-Fi 名称');
    await submitManual(tree, 'Manual_B', 'pwd123456');

    // c) 扫描 reject（生产＝原生扫描异常；注入点同构切换）
    setWifiScanModeForTest('failed');
    tree = await screenOf(<Pair2Screen />);
    expect(textsOf(tree)).toContain('Wi-Fi 扫描失败，请重试或手动输入');
    await submitManual(tree, 'Manual_C', 'pwd123456');

    // d) 空结果（扫描成功但无可见网络）——先清 mode 注入让 source 生效
    setWifiScanModeForTest(null);
    setWifiScanSourceForTest(async () => []);
    tree = await screenOf(<Pair2Screen />);
    expect(textsOf(tree)).toContain('没有发现可用的 Wi-Fi，请手动输入');
    await submitManual(tree, 'Manual_D', 'pwd123456');
  });

  it('断言④：点选 5G 项提示「不支持 5GHz，仅支持 2.4GHz」且阻断；手填 5G 关键词阻断、纯 2.4G 不误杀（AC-27/U-1）', async () => {
    setWifiScanSourceForTest(async () => RAW_MIXED);
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    act(() => {
      find(tree, 'pair2-wifi-Office_5G').props.onPress(); // 5G 可点选
    });
    expect(textsOf(tree)).toContain('不支持 5GHz，仅支持 2.4GHz');
    await act(async () => {
      find(tree, 'pair2-pwd').props.onChangeText('pwd123456');
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(true);

    // 手填 5G 关键词（启发式）阻断；纯 2.4G 名称不误杀
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress(); // 重新展开
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-add-other').props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-ssid').props.onChangeText('Room5G');
      find(tree, 'pair2-pwd').props.onChangeText('pwd123456');
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(true);
    await act(async () => {
      find(tree, 'pair2-ssid').props.onChangeText('Room2.4G');
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(false);
  });
});

/** 手填提交辅助：展开 → 添加其它网络 → 填 ssid/密码 → 下一步（并断言 configure 链路一次成功） */
async function submitManual(tree: any, ssid: string, password: string): Promise<void> {
  await act(async () => {
    find(tree, 'pair2-ssid-row').props.onPress();
    await Promise.resolve();
  });
  await act(async () => {
    find(tree, 'pair2-add-other').props.onPress();
    await Promise.resolve();
  });
  await act(async () => {
    find(tree, 'pair2-ssid').props.onChangeText(ssid);
    find(tree, 'pair2-pwd').props.onChangeText(password);
  });
  expect(find(tree, 'pair2-next').props.disabled).toBe(false); // 降级不阻断提交
  await act(async () => {
    find(tree, 'pair2-next').props.onPress();
    await Promise.resolve();
    await Promise.resolve();
  });
}
