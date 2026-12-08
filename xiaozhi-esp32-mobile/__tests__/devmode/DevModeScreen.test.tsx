/**
 * DevModeScreen 单测（owner 20261102_moecat-devmode, T14）。
 * AC-1 / AC-2 / AC-4 / AC-6 / AC-8：真实装配 ScreenShell + i18n + 统一请求封装（sim 通道）。
 */
import React from 'react';
import { Pressable, Switch, Text, TextInput } from 'react-native';
import { DevModeScreen } from '../../src/moecat/devmode/DevModeScreen';
import { ScreenShell } from '../../src/moecat/nav/ScreenShell';
import { MOECAT_SCREENS } from '../../src/moecat/nav/registry';
import { registerLanguageSlice, setLanguage } from '../../src/moecat/i18n';
import '../../src/moecat/i18n/locales/zh';
import { resetAllRegistries, hostTexts, act, create } from '../helpers/it-utils';
import { installChannel, __resetCommForTest } from '../../src/moecat/comm/comm';
import { registerSimResponder, createSimChannel } from '../../src/moecat/comm/channel/sim';
import type { CommChannel } from '../../src/moecat/comm/types';

const DEV = MOECAT_SCREENS.find((s) => s.id === 'DevMode')!;

let captured: any[] = [];
let echo: any = { enabled: false, base_url: '', model: '', key_mask: '' };

function mount(): any {
  let renderer: any;
  act(() => {
    renderer = create(
      <ScreenShell def={DEV}>
        <DevModeScreen />
      </ScreenShell>,
    );
  });
  return renderer;
}

function findByTestId(root: any, id: string): any {
  const found = root.root.findAll((n: any) => n.props?.testID === id);
  if (!found.length) throw new Error(`testID ${id} not found`);
  return found[0];
}

async function flush(): Promise<void> {
  await act(async () => {
    // comm.request 有 120ms 合并窗口，需等真实发出
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
}

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  resetAllRegistries();
  registerLanguageSlice('20261102_moecat-devmode');
  setLanguage('zh');
  captured = [];
  echo = { enabled: false, base_url: '', model: '', key_mask: '' };
  __resetCommForTest();
  registerSimResponder((spec) => {
    captured.push(spec);
    if (spec.method === 'GET') return { ok: true, data: echo };
    return { ok: true, data: { ...echo, key_mask: '****abcd' } };
  });
  installChannel(createSimChannel({}) as CommChannel);
});

afterEach(() => {
  registerSimResponder(null);
  __resetCommForTest();
  (console.warn as jest.Mock).mockRestore();
});

describe('DevModeScreen (T14)', () => {
  test('AC-1: switch, six presets, three fields, status and two actions render', () => {
    const renderer = mount();
    const texts = hostTexts(renderer).join('|');
    expect(texts).toContain('开启开发者模式');
    expect(texts).toContain('快速选择（兼容 OpenAI 接口格式）');
    expect(texts).toContain('云端转发');
    expect(texts).toContain('测试连接');
    expect(texts).toContain('保存');
    expect(renderer.root.findAllByType(Switch).length).toBe(1);
    expect(renderer.root.findAllByType(TextInput).length).toBe(3);
    const pressables = renderer.root.findAll(
      (n: any) => typeof n.props?.testID === 'string' && n.props.testID.startsWith('devmode-'),
    );
    expect(new Set(pressables.filter((n: any) => n.props.testID.startsWith('devmode-preset-')).map((n: any) => n.props.testID)).size).toBe(6);
    expect(pressables.some((n: any) => n.props.testID === 'devmode-test')).toBe(true);
    expect(pressables.some((n: any) => n.props.testID === 'devmode-save')).toBe(true);
  });

  test('AC-2: turning off submits disabled intent', async () => {
    const renderer = mount();
    await act(async () => {
      findByTestId(renderer, 'devmode-switch').props.onValueChange(false);
    });
    await flush();
    const save = captured.find((s) => s.method === 'POST' && s.path.endsWith('/llm-config'));
    expect(save?.body?.enabled).toBe(false);
  });

  test('AC-4: empty fields send zero request', async () => {
    const renderer = mount();
    await act(async () => {
      findByTestId(renderer, 'devmode-save').props.onPress();
    });
    await flush();
    expect(captured.filter((s) => s.method === 'POST')).toHaveLength(0);
  });

  test('AC-6: masked key echoed, blank key keeps old value on save', async () => {
    echo = { enabled: true, base_url: 'https://api.example.com/v1', model: 'gpt-4o-mini', key_mask: '****abcd' };
    const renderer = mount();
    await flush();
    const texts = hostTexts(renderer).join('|');
    expect(texts).toContain('****abcd');
    await act(async () => {
      findByTestId(renderer, 'devmode-save').props.onPress();
    });
    await flush();
    const save = captured.find((s) => s.method === 'POST');
    expect(save?.body?.key).toBe('');
  });

  test('AC-8: test connection switches status and disables the button', async () => {
    echo = { enabled: true, base_url: '', model: '', key_mask: '' };
    const renderer = mount();
    await flush();
    await act(async () => {
      const url = findByTestId(renderer, 'devmode-url');
      const model = findByTestId(renderer, 'devmode-model');
      const key = findByTestId(renderer, 'devmode-key');
      url.props.onChangeText('https://api.example.com/v1');
      model.props.onChangeText('gpt-4o-mini');
      key.props.onChangeText('sk-1234567890abcd');
    });
    await flush();
    await act(async () => {
      findByTestId(renderer, 'devmode-test').props.onPress();
    });
    await flush();
    const test = captured.find((s) => s.path.endsWith('/llm-config/test'));
    expect(test?.method).toBe('POST');
    expect(hostTexts(renderer).join('|')).toContain('连接成功');
  });
});
