/**
 * 自建双列数字滚轮选择器（DEC-10，round-5 scope upgrade；owner 20261102_moecat-remind）。
 * 小时 0-23 / 分钟 0-59 双列滚轮，零外部依赖——`@react-native-community/datetimepicker` 是原生
 * 模块（Web 端需另写变体且无法匹配原型 INV-5 观感），故滚轮以纯 RN 原语绘制。
 *
 * 【手势归属 · AC-48 / AC-49（20261210_wheel_gesture，第 8 轮缺陷修复）】
 * 原实现只在 `onMoveShouldSetPanResponder` 判手势，而 RN 响应器协商顺序是「捕获阶段（根→叶）先于
 * 冒泡阶段（叶→根）」：祖先 `ScrollView`（编辑页 `keyboardShouldPersistTaps="handled"`，其
 * `onStartShouldSetResponder` 在该配置下返回 true）在手势起始阶段即成为响应者，滚轮列的
 * `PanResponder` 永远拿不到手势——拖动滚轮实际滚动的是外层页面。修复口径：
 * ① 滚轮视口在**捕获阶段**接管手势（`onStartShouldSetPanResponderCapture` 恒真）→ 手势接触瞬间
 *    滚轮成为唯一响应者，外层页面不再参与该次手势（页面内容位移恒为 0）；
 * ② 滚轮项改为**不参与响应器竞争**的呈现节点（读屏仍可经 `onAccessibilityTap` 点选），点击判定收归
 *    滚轮自身：每项在触摸开始时记录自身序号，释放时按整段位移与阈值分流——位移 ≤ 阈值视为点按，
 *    直接选中命中项并回填、不发生吸附滚动；超过阈值视为拖动，按位移吸附到最近项。一次手势只产生
 *    一种结果；点按未命中任何项时保持原值。
 *
 * 每列独立回填自己那一列（列间互不影响），取值契约不变（`HH:MM` 固定宽、0–23 / 0–59）。
 * 视觉只读取令牌（S-2），组件内零用户可见文案字面量（S-1），无障碍标签经 props 由调用方 t() 传入。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { tokens } from '../../theme/tokens';

const ITEM_HEIGHT = 40;
const WHEEL_ROWS = 5;
/** 点按阈值（px）：整段手势位移不超过该值即视为点按（否则视为拖动） */
const TAP_SLOP = 8;

/** "HH:MM" -> {hour, minute}（editor seed helper；fixed-width HH:MM per API-3/API-4）。 */
export function parseHHMM(value: string): { hour: number; minute: number } {
  const [h, m] = value.split(':');
  return { hour: Number.parseInt(h, 10), minute: Number.parseInt(m, 10) };
}

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** 释放判定结果：点按命中项序号，或拖动吸附后的序号 */
export interface WheelReleaseDecision {
  kind: 'tap' | 'drag';
  index: number;
}

/**
 * 滚轮释放判定（点按 / 拖动分流，AC-49）：
 * 整段手势位移不超过阈值即视为点按 → 取命中项序号（未命中任何项返回 null，保持原值）；
 * 超过阈值视为拖动 → 取拖动偏移吸附的最近项序号。序号越界一律夹取到合法区间。
 */
export function resolveWheelRelease(params: {
  moved: number;
  tappedIndex: number | null;
  offset: number;
  itemHeight: number;
  valueCount: number;
}): WheelReleaseDecision | null {
  const { moved, tappedIndex, offset, itemHeight, valueCount } = params;
  const clamp = (index: number): number => Math.max(0, Math.min(valueCount - 1, index));
  if (Math.abs(moved) <= TAP_SLOP) {
    if (tappedIndex === null) return null; // 点按未命中任何项：保持原值
    return { kind: 'tap', index: clamp(tappedIndex) };
  }
  return { kind: 'drag', index: clamp(Math.round(offset / itemHeight)) };
}

/** {hour, minute} -> "HH:MM"（fixed width so string comparison stays valid）。 */
export function formatHHMM(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)}`;
}

interface WheelColumnProps {
  values: number[];
  selected: number;
  onSelect: (value: number) => void;
  /** item testID = `${testPrefix}-${value}` */
  testPrefix: string;
  a11yLabel: string;
}

function WheelColumn({
  values,
  selected,
  onSelect,
  testPrefix,
  a11yLabel,
}: WheelColumnProps): React.ReactElement {
  const offsetRef = useRef(selected * ITEM_HEIGHT);
  // translateY = PAD - offset keeps item `offset / ITEM_HEIGHT` inside the fixed band.
  const translateY = useRef(
    new Animated.Value((WHEEL_ROWS / 2 - 0.5) * ITEM_HEIGHT - offsetRef.current),
  ).current;
  // Latest-callback ref: the PanResponder is created once, so a direct closure would go
  // stale on the sibling column's value (hour drag would re-send a stale minute).
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);
  const startOffsetRef = useRef(0);
  // 点按命中的项序号：由项在触摸开始时写入，释放时读取（null = 本次手势未命中任何项）
  const tapIndexRef = useRef<number | null>(null);

  // Track the selected item whenever selection changes (mount, tap, drag release).
  useEffect(() => {
    offsetRef.current = selected * ITEM_HEIGHT;
    Animated.timing(translateY, {
      toValue: (WHEEL_ROWS / 2 - 0.5) * ITEM_HEIGHT - selected * ITEM_HEIGHT,
      duration: 120,
      useNativeDriver: false, // JS driver: runs identically on native, web and jest
    }).start();
  }, [selected, translateY]);

  const panResponder = useRef(
    PanResponder.create({
      onPanResponderGrant: () => {
        startOffsetRef.current = offsetRef.current;
      },
      onPanResponderMove: (_e, g) => {
        const max = (values.length - 1) * ITEM_HEIGHT;
        const next = Math.max(0, Math.min(max, startOffsetRef.current - g.dy));
        offsetRef.current = next;
        translateY.setValue((WHEEL_ROWS / 2 - 0.5) * ITEM_HEIGHT - next);
      },
      onPanResponderRelease: (_e, g) => {
        const tapped = tapIndexRef.current;
        tapIndexRef.current = null;
        // 点按与拖动分流（AC-49）：位移不超过阈值 = 点按命中项直接选中；超过阈值 = 拖动后吸附
        const decision = resolveWheelRelease({
          moved: g.dy,
          tappedIndex: tapped,
          offset: offsetRef.current,
          itemHeight: ITEM_HEIGHT,
          valueCount: values.length,
        });
        if (decision === null) return; // 点按未命中任何项：保持原值
        onSelectRef.current(values[decision.index]);
      },
      onPanResponderTerminate: () => {
        tapIndexRef.current = null;
      },
    }),
  ).current;

  return (
    <View style={styles.column} accessibilityLabel={a11yLabel}>
      <View
        style={styles.viewport}
        {...panResponder.panHandlers}
        // 捕获阶段接管手势（RN 标准 responder prop；PanResponder 的 panHandlers 里同名键为
        // undefined，故须放在展开之后）：手势接触瞬间滚轮即成为唯一响应者，
        // 祖先滚动容器不再参与该次手势（AC-48）
        onStartShouldSetResponderCapture={() => true}
      >
        <Animated.View style={{ transform: [{ translateY }] }}>
          {values.map((value, index) => (
            <View
              key={value}
              testID={`${testPrefix}-${value}`}
              accessibilityRole="button"
              accessibilityState={{ selected: value === selected }}
              // 读屏点选路径（不参与响应器竞争，故用 onAccessibilityTap 而非 onPress）
              onAccessibilityTap={() => onSelect(value)}
              // 记录点按命中的项序号，供释放时判定「点按 vs 拖动」
              onTouchStart={() => {
                tapIndexRef.current = index;
              }}
              style={styles.item}
            >
              <Text
                style={[
                  styles.itemText,
                  value === selected ? styles.itemTextSelected : null,
                ]}
              >
                {pad2(value)}
              </Text>
            </View>
          ))}
        </Animated.View>
        <View style={styles.band} pointerEvents="none" />
      </View>
    </View>
  );
}

interface TimeWheelPickerProps {
  hour: number;
  minute: number;
  /** Per-column callbacks (NOT a merged pair): the parent merges dimension-wise with
   * functional state updates, so back-to-back taps can never replay a stale sibling
   * value (an onChange(hour, minute) pair would race the not-yet-re-rendered prop). */
  onHourChange: (hour: number) => void;
  onMinuteChange: (minute: number) => void;
  /** testID root: items render `${testID}-hour-${n}` / `${testID}-minute-${n}` */
  testID: string;
  a11yLabel: string;
}

export function TimeWheelPicker({
  hour,
  minute,
  onHourChange,
  onMinuteChange,
  testID,
  a11yLabel,
}: TimeWheelPickerProps): React.ReactElement {
  const hours = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const minutes = useMemo(() => Array.from({ length: 60 }, (_, i) => i), []);
  return (
    <View style={styles.row} testID={testID}>
      <WheelColumn
        values={hours}
        selected={hour}
        onSelect={onHourChange}
        testPrefix={`${testID}-hour`}
        a11yLabel={a11yLabel}
      />
      <WheelColumn
        values={minutes}
        selected={minute}
        onSelect={onMinuteChange}
        testPrefix={`${testID}-minute`}
        a11yLabel={a11yLabel}
      />
    </View>
  );
}

/**
 * 时间输入字段：默认只显示 HH:MM 输入框，点击后才展开滚轮（滑块）。
 * 所有时间设置点共用本组件，保证「点击输入时才出现滑块」在闹钟时刻 / 起始 / 结束一致生效；
 * 展开态只影响呈现，时间值与保存契约不变（HH:MM 由调用方 t() 之外的纯数据渲染）。
 */
export function TimeWheelField(props: TimeWheelPickerProps): React.ReactElement {
  const { hour, minute, testID, a11yLabel } = props;
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.fieldWrap} testID={`${testID}-field`}>
      <Pressable
        onPress={() => setExpanded((prev) => !prev)}
        testID={`${testID}-input`}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        accessibilityState={{ expanded }}
        style={styles.timeInput}
      >
        <Text style={styles.timeInputText}>{formatHHMM(hour, minute)}</Text>
      </Pressable>
      {expanded ? <TimeWheelPicker {...props} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fieldWrap: { gap: 8 },
  timeInput: {
    minHeight: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tokens.remind.cardBorder,
    backgroundColor: tokens.remind.tabBar,
    paddingHorizontal: 12,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  timeInputText: { color: tokens.text, fontSize: tokens.fontSize.body },
  row: { flexDirection: 'row', gap: 10 },
  column: { flex: 1 },
  viewport: {
    height: WHEEL_ROWS * ITEM_HEIGHT,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: tokens.remind.cardBorder,
    backgroundColor: tokens.remind.tabBar,
    overflow: 'hidden',
  },
  band: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: (WHEEL_ROWS / 2 - 0.5) * ITEM_HEIGHT,
    height: ITEM_HEIGHT,
    backgroundColor: tokens.remind.cardGradient,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: tokens.remind.cardBorder,
  },
  item: { height: ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  itemText: { fontSize: tokens.fontSize.body, color: tokens.subText },
  itemTextSelected: {
    fontSize: tokens.fontSize.header,
    color: tokens.text,
    fontWeight: '700',
  },
});
