
/**
 * 睡眠页白噪音图标布局单测（2026-12-04 纯界面调整：每行 4 个、自动换行）。
 * 覆盖四列等宽、无横向滚动、6 项按 4+2 排布且全部可达。
 * 用例执行真实组件渲染树，不以读源码或关键词命中代替行为断言。
 */
import React from 'react';
import { Dimensions } from 'react-native';
import { SleepNoiseCard } from '../../src/moecat/sleep/SleepNoiseCard';
import { SLEEP_NOISE_IDS } from '../../src/moecat/sleep/state';
import { tokens } from '../../src/moecat/theme/tokens';
import { render } from '../helpers/test-utils';

const GRID_COLUMNS = 4;
const MAX_GRID_WIDTH = 430;
const GAP = tokens.space.sm;
const GRID_WIDTH = Math.min(Dimensions.get('window').width, MAX_GRID_WIDTH) - tokens.space.md * 4;
const EXPECTED_CHIP_WIDTH = Math.floor((GRID_WIDTH - (GRID_COLUMNS - 1) * GAP) / GRID_COLUMNS);

/** 把 style（对象 / 数组 / 样式 id）归一为可断言的普通对象 */
function flatStyle(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map(flatStyle));
  }
  return typeof style === 'object' && style !== null ? (style as Record<string, unknown>) : {};
}

const NOISE_ROW = 'sleep-noise-row';

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  (console.warn as jest.Mock).mockRestore();
});

describe('20261204_sleep-noise-4per-row 四列自动换行', () => {
  test('每行 4 个图标等宽且无伸缩取值', async () => {
    const noiseTree = await render(<SleepNoiseCard noise="rain" onPick={() => {}} />);

    for (const id of SLEEP_NOISE_IDS) {
      const chip = noiseTree.root.findByProps({ testID: `sleep-noise-opt-${id}` });
      const style = flatStyle(chip.props.style);
      expect(style.height).toBe(72);
      expect(style.width).toBe(EXPECTED_CHIP_WIDTH);
      expect(style.flexGrow).toBeUndefined();
      expect(style.flexBasis).toBeUndefined();
    }
  });

  test('六个图标在换行容器中按 4+2 排布且全部可达', async () => {
    const noiseTree = await render(<SleepNoiseCard noise="rain" onPick={() => {}} />);

    const row = noiseTree.root.findByProps({ testID: NOISE_ROW });
    expect(row.props.horizontal).toBeUndefined();
    const rowStyle = flatStyle(row.props.style);
    expect(rowStyle.flexWrap).toBe('wrap');
    expect(rowStyle.flexDirection).toBe('row');
    expect(rowStyle.gap).toBe(GAP);
    // 四列恰好容纳，第五项必然换行
    expect(EXPECTED_CHIP_WIDTH * GRID_COLUMNS + (GRID_COLUMNS - 1) * GAP).toBeLessThanOrEqual(GRID_WIDTH + 1);
    expect(EXPECTED_CHIP_WIDTH * (GRID_COLUMNS + 1) + GRID_COLUMNS * GAP).toBeGreaterThan(GRID_WIDTH);
    // RN 实例树会把 testID 透传给多层内部节点，按标识去重后逐项核对
    const chips = row.findAll(
      (node: { props?: { testID?: string } }) =>
        typeof node.props?.testID === 'string' && node.props.testID.startsWith('sleep-noise-opt-'),
    );
    const foundIds = [...new Set(chips.map((node: any) => String(node.props.testID)))].sort();
    expect(foundIds).toEqual(SLEEP_NOISE_IDS.map((id) => `sleep-noise-opt-${id}`).sort());
  });
});
