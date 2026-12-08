/**
 * 三段步骤进度条（moecat-pairing，20261203_pair-align · AC-17/AC-1）。
 * 原型 Pair1~3 顶栏步骤指示：当前步点亮（渐变）、后续步暗态；步数只进不退由各屏传入 step 决定。
 * 原型 Pair1.dc.html：三段各 22×5 圆角小条（非横贯整屏）。
 * 零色值字面量（tokens）、零文案字面量（无文字，纯指示条）。
 */
import React from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {Defs, LinearGradient, Rect, Stop} from 'react-native-svg';
import {tokens} from '../theme/tokens';

function LitSeg(): React.ReactElement {
  return (
    <Svg width={22} height={5} testID="pair-step-lit">
      <Defs>
        <LinearGradient id="pairStepLit" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={tokens.gradientNav[0]} />
          <Stop offset="1" stopColor={tokens.gradientNav[1]} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={22} height={5} rx={3} fill="url(#pairStepLit)" />
    </Svg>
  );
}

export function StepIndicator({step, total = 3}: {step: number; total?: number}): React.ReactElement {
  return (
    <View style={styles.row} testID={`pair-steps-${step}`}>
      {Array.from({length: total}, (_, i) => (
        <View key={i} style={styles.seg}>
          {i < step ? <LitSeg /> : <View style={styles.segOff} />}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', gap: 5, marginBottom: tokens.space.md},
  seg: {width: 22, height: 5},
  segOff: {width: 22, height: 5, borderRadius: 3, backgroundColor: tokens.line},
});
