/**
 * Pair2 手机侧 Wi-Fi 自动扫描单测（moecat-pairing，20261209_wifi-scan-list · AC-24~AC-27 + AC-18 回归）。
 * mock ../api（对齐 PairAlign.test.tsx 既有约定，不桩掉屏组件自身）；scanWifi 返回 WifiScanResult
 * 结果对象（真实链路与注入钩子同构归 PairWifiScanIT）。断言到文本/禁用态/调用次数层。
 * 覆盖：进屏自动扫一次 + 列表全量渲染（ssid/信号强弱/锁标/去重/含 5G）（AC-24）、
 * 点选锁定 + 「添加其它网络」手填（AC-25）、四类降级装配（AC-26）、
 * 选 5G 提示阻断 + 手填启发式不误杀（AC-27）、既有 Pair2 控件回归（AC-18）。
 */
import React from 'react';

// 脉冲动画为无限 loop——测试环境 mock 掉 Animated 驱动，防 OOM 与 teardown 后回调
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

const mockConfigure = jest.fn();
const mockScanWifi = jest.fn();
const mockNavigateTo = jest.fn();

jest.mock('../api', () => ({
  configure: (ssid: string, password: string) => mockConfigure(ssid, password),
  scanWifi: () => mockScanWifi(),
  status: () => () => undefined,
  currentSsid: () => null,
  __getStageEventForTest: () => null,
  __resetPairingForTest: jest.fn(),
  __setScanResultForTest: jest.fn(),
  __setStageEventForTest: jest.fn(),
}));

jest.mock('../../nav/index', () => ({
  navigateTo: (...args: unknown[]) => mockNavigateTo(...args),
  goBack: jest.fn(),
}));

import '../../i18n/locales/zh'; // 文案键全量取值（零文案字面量）
import {act, create} from 'react-test-renderer';
import {NavigationContainer} from '@react-navigation/native';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import {Pair2Screen} from '../Pair2Screen';
import type {WifiScanResult} from '../types';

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

function okResult(overrides: Partial<WifiScanResult> = {}): WifiScanResult {
  return {items: [], available: true, reason: null, ...overrides};
}

beforeEach(() => {
  mockConfigure.mockReset();
  mockScanWifi.mockReset();
  mockNavigateTo.mockReset();
  mockScanWifi.mockResolvedValue(okResult());
});

describe('AC-24 进屏自动扫描与列表渲染', () => {
  it('AC-24 进屏自动调用 scanWifi 恰一次（无需展开/点击），扫描中显示提示', async () => {
    mockScanWifi.mockReturnValue(new Promise(() => undefined)); // 挂起 = 扫描中
    const tree = await screenOf(<Pair2Screen />);
    expect(mockScanWifi).toHaveBeenCalledTimes(1);
    expect(textsOf(tree)).toContain('正在扫描附近的 Wi-Fi…');
  });

  it('AC-24 列表全量渲染：2.4G 与 5G 项均呈现，每行含 ssid + 信号强/弱 + 加密锁标', async () => {
    mockScanWifi.mockResolvedValue(
      okResult({
        items: [
          {ssid: 'Home_2.4G', band: '2.4g', rssi: -40, secure: true},
          {ssid: 'Office_5G', band: '5g', rssi: -50, secure: false},
          {ssid: 'Weak_2.4G', band: '2.4g', rssi: -75, secure: true},
        ],
      }),
    );
    const tree = await screenOf(<Pair2Screen />);
    // 列表在选择按钮面板内（AC-18 形态）：先展开
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    const texts = textsOf(tree);
    expect(texts).toContain('Home_2.4G'); // 2.4G 项
    expect(texts).toContain('Office_5G'); // CHK-4：5G 项可见（点选后才提示，不隐藏）
    expect(texts).toContain('Weak_2.4G');
    expect(texts.join('')).toContain('强'); // rssi=-40 → 强（CHK-1）
    expect(texts.join('')).toContain('弱'); // rssi=-75 → 弱（CHK-1）
    expect(find(tree, 'pair2-wifi-lock-Home_2.4G')).toBeTruthy(); // 加密锁标（CHK-1）
    expect(find(tree, 'pair2-wifi-lock-Office_5G')).toBeUndefined(); // 未加密无锁标
    // 既有 SSID 选择按钮形态仍在（AC-18 不回退）
    expect(find(tree, 'pair2-ssid-row')).toBeTruthy();
  });

  it('AC-24 同名 SSID 去重后 UI 只渲染一行且取最强信号（CHK-3；去重逻辑本身由 IT-6 断言①经真实适配层验证）', async () => {
    mockScanWifi.mockResolvedValue(
      okResult({
        items: [{ssid: 'Same_SSID', band: '2.4g', rssi: -45, secure: false}], // 适配层去重后形态（-45 强于 -70）
      }),
    );
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    const dupCount = textsOf(tree).filter((s) => s === 'Same_SSID').length;
    expect(dupCount).toBe(1); // 同名只一行（textsOf 对同一 Text 会经 props/instance 双计，1 行即 1 次）
  });

  it('AC-24 信号取不到显示「—」占位不伪造', async () => {
    mockScanWifi.mockResolvedValue(okResult({items: [{ssid: 'NoRssi', band: '2.4g', rssi: null, secure: null}]}));
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    expect(textsOf(tree).join('')).toContain('—');
  });
});

describe('AC-25 点选锁定与「添加其它网络」手填', () => {
  const ITEMS = [{ssid: 'Home_2.4G', band: '2.4g' as const, rssi: -40, secure: true}];

  it('AC-25 点选列表项后 SSID 锁定：面板收起、无直接手填框；值回显', async () => {
    mockScanWifi.mockResolvedValue(okResult({items: ITEMS}));
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    act(() => {
      find(tree, 'pair2-wifi-Home_2.4G').props.onPress();
    });
    // 选中后面板收起（锁定态），无直接手填输入框
    expect(find(tree, 'pair2-ssid-panel')).toBeUndefined();
    expect(find(tree, 'pair2-ssid')).toBeUndefined();
    expect(textsOf(tree).join('')).toContain('Home_2.4G'); // ssidRow 回显选中值
  });

  it('AC-25 「添加其它网络」展开手填框；手填值与点选值走同一提交链路', async () => {
    mockScanWifi.mockResolvedValue(okResult({items: ITEMS}));
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      find(tree, 'pair2-wifi-Home_2.4G').props.onPress(); // 点选锁定
    });
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress(); // 重新展开列表
      await Promise.resolve();
    });
    act(() => {
      find(tree, 'pair2-add-other').props.onPress(); // 「添加其它网络」
    });
    expect(find(tree, 'pair2-ssid')).toBeTruthy(); // 手填框出现
    await act(async () => {
      find(tree, 'pair2-ssid').props.onChangeText('Manual_Net');
      find(tree, 'pair2-pwd').props.onChangeText('12345678');
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(false);
    await act(async () => {
      find(tree, 'pair2-next').props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockConfigure).toHaveBeenCalledTimes(1);
    expect(mockConfigure).toHaveBeenCalledWith('Manual_Net', '12345678');
    expect(mockNavigateTo).toHaveBeenCalledWith('Pair3');
  });

  it('AC-25 未选择任何网络时，「添加其它网络」是唯一手填入口（无常驻手填框）', async () => {
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    expect(find(tree, 'pair2-add-other')).toBeTruthy();
    expect(find(tree, 'pair2-ssid')).toBeUndefined(); // 未点「添加其它网络」前无手填框
  });
});

describe('AC-26 降级与异常态', () => {
  async function degradedOf(result: WifiScanResult): Promise<any> {
    mockScanWifi.mockResolvedValue(result);
    return screenOf(<Pair2Screen />);
  }

  it('AC-26 能力不可用（Web/iOS）渲染对应提示且「添加其它网络」+ 手填 + 提交可用', async () => {
    const tree = await degradedOf(okResult({items: [], available: false, reason: 'unavailable'}));
    expect(textsOf(tree)).toContain('当前环境不支持自动扫描，请手动输入 Wi-Fi 名称');
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-add-other').props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-ssid').props.onChangeText('Manual_2.4G');
      find(tree, 'pair2-pwd').props.onChangeText('12345678');
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(false);
    await act(async () => {
      find(tree, 'pair2-next').props.onPress();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockConfigure).toHaveBeenCalledWith('Manual_2.4G', '12345678');
  });

  it('AC-26 权限拒绝渲染权限提示；扫描失败渲染失败提示；空结果显示空态', async () => {
    const perm = await degradedOf(okResult({items: [], available: false, reason: 'permissionDenied'}));
    expect(textsOf(perm)).toContain('需要开启位置/Wi-Fi 权限才能自动扫描，请手动输入 Wi-Fi 名称');

    const fail = await degradedOf(okResult({items: [], available: false, reason: 'failed'}));
    expect(textsOf(fail)).toContain('Wi-Fi 扫描失败，请重试或手动输入');

    const empty = await degradedOf(okResult({items: [], available: true, reason: null}));
    expect(textsOf(empty)).toContain('没有发现可用的 Wi-Fi，请手动输入');
  });

  it('AC-26 扫描结束后「重新扫描」按钮可见且可触发重扫；扫描中禁用', async () => {
    let releaseFirst: (r: WifiScanResult) => void = () => undefined;
    mockScanWifi.mockReturnValue(new Promise<WifiScanResult>((resolve) => {
      releaseFirst = resolve; // 首扫可控完成
    }));
    const tree = await screenOf(<Pair2Screen />);
    expect(find(tree, 'pair2-rescan').props.disabled).toBe(true); // 扫描中禁用防重

    await act(async () => {
      releaseFirst(okResult({items: [], available: true, reason: null})); // 首扫完成
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(find(tree, 'pair2-rescan').props.disabled).toBe(false); // 扫描结束可重扫

    mockScanWifi.mockResolvedValue(okResult({items: [], available: true, reason: null}));
    await act(async () => {
      find(tree, 'pair2-rescan').props.onPress(); // 触发重扫
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockScanWifi).toHaveBeenCalledTimes(2);
  });
});

describe('AC-27 5GHz 选中提示阻断与启发式', () => {
  const MIXED = [
    {ssid: 'Home_2.4G', band: '2.4g' as const, rssi: -40, secure: true},
    {ssid: 'Office_5G', band: '5g' as const, rssi: -50, secure: false},
  ];

  it('AC-27 点选 5GHz 项：提示「不支持 5GHz，仅支持 2.4GHz」且下一步禁用', async () => {
    mockScanWifi.mockResolvedValue(okResult({items: MIXED}));
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    act(() => {
      find(tree, 'pair2-wifi-Office_5G').props.onPress(); // CHK-4：5G 可点选
    });
    expect(textsOf(tree)).toContain('不支持 5GHz，仅支持 2.4GHz');
    await act(async () => {
      find(tree, 'pair2-pwd').props.onChangeText('12345678');
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(true); // 阻断提交
    expect(mockConfigure).not.toHaveBeenCalled();
  });

  it('AC-27 手填 5G 关键词阻断（启发式不变）；纯 2.4G 名称不误杀（U-1）', async () => {
    const tree = await screenOf(<Pair2Screen />);
    await act(async () => {
      find(tree, 'pair2-ssid-row').props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-add-other').props.onPress();
      await Promise.resolve();
    });
    await act(async () => {
      find(tree, 'pair2-ssid').props.onChangeText('My5G_Home');
      find(tree, 'pair2-pwd').props.onChangeText('12345678');
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(true); // 5G 关键词阻断
    expect(textsOf(tree)).toContain('不支持 5GHz 网络，请选择 2.4GHz 网络'); // AC-18 原提示仍在
    await act(async () => {
      find(tree, 'pair2-ssid').props.onChangeText('My_2.4G_Home'); // 含 5G 字样? 否——纯 2.4G 名称
    });
    expect(find(tree, 'pair2-next').props.disabled).toBe(false); // 不误杀
  });
});

describe('AC-18 既有 Pair2 控件回归', () => {
  it('AC-18 主/副标题 + 完整双频告警条 + 密码眼睛显隐 + 渐变下一步均在', async () => {
    const tree = await screenOf(<Pair2Screen />);
    const texts = textsOf(tree);
    expect(texts).toContain('让小泡泡连上家里的网络');
    expect(texts).toContain('联网后才能和你聊天、更新表情和固件');
    expect(texts.join('')).toContain('如果路由器是双频合一');
    expect(find(tree, 'pair2-band')).toBeTruthy();
    const pwd = find(tree, 'pair2-pwd');
    expect(pwd.props.secureTextEntry).toBe(true);
    act(() => {
      find(tree, 'pair2-eye').props.onPress();
    });
    expect(find(tree, 'pair2-pwd').props.secureTextEntry).toBe(false);
    expect(find(tree, 'pair2-next')).toBeTruthy();
    expect(find(tree, 'pair-steps-2')).toBeTruthy(); // 步骤条第 2 步
  });
});
