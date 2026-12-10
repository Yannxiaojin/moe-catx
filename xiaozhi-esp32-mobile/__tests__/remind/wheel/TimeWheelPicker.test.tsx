/**
 * TimeWheelPicker unit tests (owner 20261102_moecat-remind round-5 T1-1; 第 8 轮
 * 20261210_wheel_gesture 补 AC-48 / AC-49 手势归属用例；mirror tree of
 * src/moecat/remind/wheel/TimeWheelPicker.tsx). Coverage: DEC-10 structural bounds (the
 * wheel can only ever emit 0-23 / 0-59 - the out-of-range input the round-1 numeric
 * TextInput allowed is structurally impossible, AC-10/AC-24 hold by construction),
 * tap-to-select onChange wiring (each column forwards its own value and preserves the
 * sibling), item selection state, the HH:MM seed/format helpers, and the round-8 gesture
 * ownership: the wheel takes the gesture in the capture phase (so the outer ScrollView
 * never scrolls together with the wheel) and tap vs drag are split by displacement.
 * The deterministic seam here is a simulated gesture (touch start → grant → move → release)
 * plus the pure release-decision function; real-device gestures stay covered by UAT.
 */
import React from 'react';
import { act, create } from 'react-test-renderer';
import {
  TimeWheelPicker,
  formatHHMM,
  parseHHMM,
  resolveWheelRelease,
} from '../../../src/moecat/remind/wheel/TimeWheelPicker';

function nodeByTestID(root: any, id: string): any {
  const matches = root.findAll((n: any) => n.props?.testID === id);
  return matches[0];
}

/** 滚轮视口节点：承载 PanResponder 的 panHandlers（onResponderRelease 等） */
function viewportOfColumn(root: any, column: 'hour' | 'minute'): any {
  const viewports = root.findAll((n: any) => typeof n.props?.onResponderRelease === 'function');
  const matched = viewports.find((n: any) =>
    n.findAll(
      (m: any) => typeof m.props?.testID === 'string' && m.props.testID.includes(`-${column}-`),
    ).length > 0,
  );
  return matched ?? viewports[0];
}

/** 最小 touchHistory：让 PanResponder 内部手势状态可算（单点触摸、位移 0） */
function fakeTouchHistory(pageY = 0): any {
  return {
    touchBank: [
      {
        touchActive: true,
        startPageX: 0,
        startPageY: 0,
        currentPageX: 0,
        currentPageY: pageY,
        currentTimeStamp: 1,
        previousPageX: 0,
        previousPageY: 0,
        previousTimeStamp: 1,
      },
    ],
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: 1,
  };
}

function fakeTouchEvent(pageY = 0): any {
  return {
    nativeEvent: {},
    touchHistory: fakeTouchHistory(pageY),
    preventDefault: () => {},
    stopPropagation: () => {},
  };
}

/** 模拟一次拖动手势：起手 → grant → 移动 dy 像素 → release */
function dragGesture(viewport: any, dy: number): void {
  const history = fakeTouchHistory();
  act(() => {
    viewport.props.onResponderGrant(fakeTouchEvent(0), { dx: 0, dy: 0 });
    history.touchBank[0].currentPageY = dy;
    history.touchBank[0].currentTimeStamp = 2;
    viewport.props.onResponderMove(fakeTouchEvent(dy), { dx: 0, dy });
    viewport.props.onResponderRelease(fakeTouchEvent(dy), { dx: 0, dy });
  });
}

/** 模拟一次点按手势：命中项记录 → grant → release（位移 0） */
function tapGesture(viewport: any, item: any): void {
  act(() => {
    item.props.onTouchStart(fakeTouchEvent(0));
    viewport.props.onResponderGrant(fakeTouchEvent(0), { dx: 0, dy: 0 });
    viewport.props.onResponderRelease(fakeTouchEvent(0), { dx: 0, dy: 0 });
  });
}

describe('20261102_moecat-remind TimeWheelPicker (T1-1 / DEC-10)', () => {
  test('AC-10 structural bounds: hour column offers exactly 0-23, minute column exactly 0-59', () => {
    let tree: any;
    act(() => {
      tree = create(
        <TimeWheelPicker hour={8} minute={0} onHourChange={() => {}} onMinuteChange={() => {}} testID="wheel" a11yLabel="time" />,
      );
    });
    // out-of-range values are structurally impossible: no such item nodes exist
    expect(nodeByTestID(tree.root, 'wheel-hour-24')).toBeUndefined();
    expect(nodeByTestID(tree.root, 'wheel-hour--1')).toBeUndefined();
    expect(nodeByTestID(tree.root, 'wheel-minute-60')).toBeUndefined();
    // both bounds exist
    expect(nodeByTestID(tree.root, 'wheel-hour-0')).toBeTruthy();
    expect(nodeByTestID(tree.root, 'wheel-hour-23')).toBeTruthy();
    expect(nodeByTestID(tree.root, 'wheel-minute-0')).toBeTruthy();
    expect(nodeByTestID(tree.root, 'wheel-minute-59')).toBeTruthy();
  });

  test('AC-10 tap select: per-column callbacks fire with the tapped value only (the parent merges dimension-wise, no stale sibling)', () => {
    const onHourChange = jest.fn();
    const onMinuteChange = jest.fn();
    let tree: any;
    act(() => {
      tree = create(
        <TimeWheelPicker hour={8} minute={0} onHourChange={onHourChange} onMinuteChange={onMinuteChange} testID="wheel" a11yLabel="time" />,
      );
    });
    // back-to-back taps without a re-render between them: each column reports its own value
    act(() => {
      tapGesture(viewportOfColumn(tree.root, 'hour'), nodeByTestID(tree.root, 'wheel-hour-7'));
      tapGesture(viewportOfColumn(tree.root, 'minute'), nodeByTestID(tree.root, 'wheel-minute-15'));
    });
    expect(onHourChange).toHaveBeenLastCalledWith(7);
    expect(onMinuteChange).toHaveBeenLastCalledWith(15);
  });

  test('AC-10/AC-24 selected item state + controlled value follow the props (round-trip)', () => {
    let tree: any;
    act(() => {
      tree = create(
        <TimeWheelPicker hour={8} minute={0} onHourChange={() => {}} onMinuteChange={() => {}} testID="wheel" a11yLabel="time" />,
      );
    });
    expect(nodeByTestID(tree.root, 'wheel-hour-8').props.accessibilityState).toMatchObject({ selected: true });
    expect(nodeByTestID(tree.root, 'wheel-hour-9').props.accessibilityState).toMatchObject({ selected: false });
    // controlled update from the parent re-renders the selection (no internal drift)
    act(() => {
      tree.update(
        <TimeWheelPicker hour={23} minute={59} onHourChange={() => {}} onMinuteChange={() => {}} testID="wheel" a11yLabel="time" />,
      );
    });
    expect(nodeByTestID(tree.root, 'wheel-hour-23').props.accessibilityState).toMatchObject({ selected: true });
    expect(nodeByTestID(tree.root, 'wheel-minute-59').props.accessibilityState).toMatchObject({ selected: true });
    expect(nodeByTestID(tree.root, 'wheel-hour-8').props.accessibilityState).toMatchObject({ selected: false });
  });

  test('DEC-10 HH:MM helpers: parse/format round-trip on the fixed-width form', () => {
    expect(parseHHMM('08:00')).toEqual({ hour: 8, minute: 0 });
    expect(parseHHMM('20:05')).toEqual({ hour: 20, minute: 5 });
    expect(formatHHMM(7, 15)).toBe('07:15');
    expect(formatHHMM(23, 59)).toBe('23:59');
    expect(formatHHMM(parseHHMM('09:30').hour, parseHHMM('09:30').minute)).toBe('09:30');
  });

  test('AC-48 gesture ownership: the wheel takes the gesture in the capture phase, so the outer ScrollView never scrolls with it', () => {
    let tree: any;
    act(() => {
      tree = create(
        <TimeWheelPicker hour={8} minute={0} onHourChange={() => {}} onMinuteChange={() => {}} testID="wheel" a11yLabel="time" />,
      );
    });
    const viewport = viewportOfColumn(tree.root, 'hour');
    // 捕获阶段接管：手势接触瞬间滚轮即成为响应者，祖先滚动容器不参与该次手势
    expect(typeof viewport.props.onStartShouldSetResponderCapture).toBe('function');
    expect(viewport.props.onStartShouldSetResponderCapture({})).toBe(true);
    // 拖动归滚轮自身处理：位移换算偏移、释放时吸附到最近项并回填
    expect(typeof viewport.props.onMoveShouldSetResponder).toBe('function');
  });

  test('AC-48 drag: dragging one column snaps to the nearest item and re-fills only that column (the sibling column is untouched)', () => {
    const onHourChange = jest.fn();
    const onMinuteChange = jest.fn();
    let tree: any;
    act(() => {
      tree = create(
        <TimeWheelPicker hour={8} minute={0} onHourChange={onHourChange} onMinuteChange={onMinuteChange} testID="wheel" a11yLabel="time" />,
      );
    });
    // 上滑一项（-40px = 1 项）
    dragGesture(viewportOfColumn(tree.root, 'hour'), -40);
    expect(onHourChange).toHaveBeenLastCalledWith(9);
    expect(onMinuteChange).not.toHaveBeenCalled();
  });

  test('AC-49 tap vs drag: a tap on an item selects that item directly (no snap scroll), a tap that hits nothing keeps the value', () => {
    const onHourChange = jest.fn();
    let tree: any;
    act(() => {
      tree = create(
        <TimeWheelPicker hour={8} minute={0} onHourChange={onHourChange} onMinuteChange={() => {}} testID="wheel" a11yLabel="time" />,
      );
    });
    const viewport = viewportOfColumn(tree.root, 'hour');
    // 点按命中项：直接选中该项的值（不是吸附后的相邻项）
    tapGesture(viewport, nodeByTestID(tree.root, 'wheel-hour-7'));
    expect(onHourChange).toHaveBeenLastCalledWith(7);
    // 点按未命中任何项：保持原值，零回填
    onHourChange.mockClear();
    act(() => {
      viewport.props.onResponderGrant(fakeTouchEvent(0), { dx: 0, dy: 0 });
      viewport.props.onResponderRelease(fakeTouchEvent(0), { dx: 0, dy: 0 });
    });
    expect(onHourChange).not.toHaveBeenCalled();
  });

  test('AC-49 release decision: tap / drag split by displacement, indices clamped to the legal range', () => {
    // 点按命中 → 命中项序号
    expect(
      resolveWheelRelease({ moved: 0, tappedIndex: 7, offset: 8 * 40, itemHeight: 40, valueCount: 24 }),
    ).toEqual({ kind: 'tap', index: 7 });
    // 点按未命中 → null（保持原值）
    expect(
      resolveWheelRelease({ moved: 2, tappedIndex: null, offset: 8 * 40, itemHeight: 40, valueCount: 24 }),
    ).toBeNull();
    // 拖动 → 偏移吸附的最近项序号
    expect(
      resolveWheelRelease({ moved: -40, tappedIndex: 0, offset: 9 * 40, itemHeight: 40, valueCount: 24 }),
    ).toEqual({ kind: 'drag', index: 9 });
    // 越界夹取
    expect(
      resolveWheelRelease({ moved: -40, tappedIndex: 0, offset: 99 * 40, itemHeight: 40, valueCount: 24 }),
    ).toEqual({ kind: 'drag', index: 23 });
  });
});
