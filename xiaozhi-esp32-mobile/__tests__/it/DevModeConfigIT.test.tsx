/**
 * IP-1 / IT-1 跨端装配链档（owner 20261102_moecat-devmode, T16）。
 * 真装配 MoeCatApp：devices 分区 → DeviceDetail「开发者模式」行 → registry.ts
 * → DevModeScreen（占位已替换）→ devmode/api.ts → comm.request（sim 通道下游桩）。
 * 不桩中间容器、不直喂 props；断言导航目标、占位替换、请求载荷含 device_id、
 * 响应回填字段与状态行。
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { registerDevicesSlice, applyServerList } from '../../src/moecat/device/store';
import { navigateTo } from '../../src/moecat/nav';
import { MOECAT_SCREENS } from '../../src/moecat/nav/registry';
import { registerLanguageSlice, setLanguage } from '../../src/moecat/i18n';
import '../../src/moecat/i18n/locales/zh';
import { registerSimResponder, type SimResponder } from '../../src/moecat/comm/channel/sim';
import {
  mountApp,
  resetAllRegistries,
  hostTexts,
  act,
  unmountAllTrees,
} from '../helpers/it-utils';

let captured: any[] = [];

async function flush(ms = 300): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

function press(tree: any, testID: string): void {
  const node = tree.root.findAll((n: any) => n.props?.testID === testID)[0];
  expect(node).toBeTruthy();
  act(() => {
    node.props.onPress();
  });
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  resetAllRegistries();
  registerDevicesSlice();
  registerLanguageSlice('20261102_moecat-devmode');
  setLanguage('zh');
  applyServerList([{ id: 'dev-A', name: '客厅小泡泡', isDefault: true, status: 'offline' }]);
  captured = [];
  registerSimResponder(((spec) => {
    captured.push(spec);
    if (spec.path === '/xiaozhi/device/list') {
      return { ok: true, data: { devices: [{ device_id: 'dev-A', device_name: '客厅小泡泡', is_default: true }] } };
    }
    if (spec.method === 'GET' && spec.path === '/xiaozhi/device/llm-config') {
      return {
        ok: true,
        data: {
          enabled: true,
          base_url: 'https://api.example.com/v1',
          model: 'gpt-4o-mini',
          key_mask: '****abcd',
        },
      };
    }
    return { ok: true, data: { reachable: true, elapsed_ms: 12 } };
  }) as SimResponder);
});

afterEach(() => {
  registerSimResponder(null);
  unmountAllTrees();
  (console.warn as jest.Mock).mockRestore();
  (console.error as jest.Mock).mockRestore();
});

describe('DevModeConfigIT（IP-1 / IT-1 跨端装配链）', () => {
  it('AC-1 导航目标：设备详情行的开发者模式入口指向 DevMode，占位已替换', async () => {
    const root = await mountApp();
    await flush();
    await act(async () => {
      navigateTo('DeviceDetail');
    });
    await flush();
    const entry = root.root.findAll((n: any) => n.props?.testID === 'device-detail-devmode');
    expect(entry.length).toBeGreaterThan(0);

    const def = MOECAT_SCREENS.find((s) => s.id === 'DevMode')!;
    expect(def.titleKey).toBe('nav.title.DevMode');
    expect(def.component).toBeTruthy();
    expect(def.component).not.toBeNull();
  });

  it('AC-1/AC-5 五跳链：入口 → 注册表 → 屏 → api → comm，载荷含 device_id 且响应回填', async () => {
    const root = await mountApp();
    await flush();
    await act(async () => {
      navigateTo('DeviceDetail');
    });
    await flush();
    press(root, 'device-detail-devmode');
    await flush(400);

    expect(root.root.findAll((n: any) => n.props?.testID === 'devmode-screen').length).toBeGreaterThan(0);
    const configGet = captured.find(
      (s) => s.method === 'GET' && s.path === '/xiaozhi/device/llm-config',
    );
    expect(configGet).toBeTruthy();
    expect(configGet.query?.device_id).toBe('dev-A');

    const texts = hostTexts(root).join('|');
    expect(texts).toContain('开启开发者模式');
    expect(texts).toContain('****abcd');
    expect(texts).toContain('模型名称');
  });
});
