/**
 * 白噪音卡（六档场景，档位 id 即真实场景 id；封面经资源注册表取用、名称经文案键取得）。
 * 标准手机宽度每行四项，宽屏每行三项，选中态恰一项。
 * 点击回调交屏装配层处理，请求与状态语义不变。
 */
import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tokens } from '../theme/tokens';
import { asset } from '../assets/registry';
import { useText } from '../i18n/index';
import { SLEEP_NOISE_IDS, type SleepNoiseId } from './state';

/** 每行图标数（2026-12-04 界面调整：四列自动换行） */
const GRID_COLUMNS = 4;

/** 宽屏上限，避免平板/Web 下 chip 过宽（原型 390×844 基准） */
const MAX_GRID_WIDTH = 430;

/** 选中态样式（亮底 + 主紫描边 + 外发光；宽度由四列网格计算） */
function chipStyle(selected: boolean, width: number) {
  return selected
    ? {
        ...styles.chipBase,
        width,
        backgroundColor: tokens.card,
        borderColor: tokens.accent,
        shadowColor: tokens.accent,
        shadowOpacity: 0.55,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 0 },
        elevation: 3,
      }
    : {
        ...styles.chipBase,
        width,
        backgroundColor: tokens.panel,
        borderColor: tokens.line,
        shadowOpacity: 0,
        elevation: 0,
      };
}

/** 卡片标题行声波图标（矢量图形） */
function WaveIcon(): React.ReactElement {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" stroke={tokens.accent} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

export interface SleepNoiseCardProps {
  /** 当前选中噪音（分区 noise 单值驱动） */
  noise: SleepNoiseId;
  /** 点噪音回调（屏装配层：分区写入 + 语义请求） */
  onPick: (noise: SleepNoiseId) => void;
}

export function SleepNoiseCard({ noise, onPick }: SleepNoiseCardProps): React.ReactElement {
  const t = useText();
  const { width: windowWidth } = useWindowDimensions();
  const [rowWidth, setRowWidth] = useState(0);
  const gridWidth = rowWidth || Math.min(windowWidth, MAX_GRID_WIDTH) - tokens.space.md * 4;
  const columns = gridWidth > MAX_GRID_WIDTH ? 3 : GRID_COLUMNS;
  const chipWidth = Math.max(0, Math.floor((gridWidth - (columns - 1) * tokens.space.sm) / columns));
  return (
    <View style={styles.card} testID="sleep-noise-card">
      <View style={styles.titleRow}>
        <WaveIcon />
        <Text style={styles.titleText}>{t('sleep.noise.title')}</Text>
      </View>
      <View
        style={styles.row}
        testID="sleep-noise-row"
        onLayout={({ nativeEvent }) => setRowWidth(Math.floor(nativeEvent.layout.width))}
      >
        {SLEEP_NOISE_IDS.map((id) => (
          <Pressable
            key={id}
            testID={`sleep-noise-opt-${id}`}
            accessibilityRole="button"
            accessibilityLabel={t(`sleep.noise.${id}`)}
            accessibilityState={{ selected: noise === id }}
            style={chipStyle(noise === id, chipWidth)}
            onPress={() => onPick(id)}
          >
            <Image
              testID={`sleep-noise-cover-${id}`}
              source={asset(`sleep.noise.${id}`)}
              style={styles.cover}
              resizeMode="contain"
            />
            <Text style={styles.noiseName}>{t(`sleep.noise.${id}`)}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: tokens.radius.lg,
    borderWidth: 1,
    borderColor: tokens.line,
    backgroundColor: tokens.panel,
    paddingVertical: tokens.space.md,
    paddingHorizontal: tokens.space.md,
    gap: tokens.space.md,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: tokens.space.sm },
  titleText: { color: tokens.text, fontSize: tokens.fontSize.title, fontWeight: '700' },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: tokens.space.sm,
  },
  chipBase: {
    height: 72,
    borderRadius: tokens.radius.md,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 2,
  },
  cover: {
    width: 42,
    height: 42,
    borderRadius: tokens.radius.pill,
  },
  noiseName: { color: tokens.text, fontSize: tokens.fontSize.body, fontWeight: '600' },
});
