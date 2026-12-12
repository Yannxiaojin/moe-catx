/**
 * 头图标题区（owner 20261102_moecat-sleep，tasks.md T6 / ui.md UI-C1 / F-1）。
 * 头图经资源注册表取用（缺项占位不白屏，AC-1）+ 底部渐隐过渡（SVG 渐变，色值全令牌，AC-2）+
 * 标题/副标题经文案键取得（零文案字面量）。纯展示：零交互、零请求。
 */
import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { tokens } from '../theme/tokens';
import { asset } from '../assets/registry';
import { useText } from '../i18n/index';
import type { SleepNoiseId } from './state';

/** 底部渐隐带高度（原型 70px 实测） */
const FADE_HEIGHT = 70;

export function SleepHeader({ noise = 'rain' }: { noise?: SleepNoiseId }): React.ReactElement {
  const t = useText();
  const artwork = asset(`sleep.noise.${noise}`);
  return (
    <View style={styles.container} testID="sleep-header">
      <Image source={artwork} style={styles.hero} resizeMode="cover" blurRadius={16} />
      {/* 底部渐隐过渡：透明 → 页面底色（两端 stop 同用令牌 bg，透明度 0→1，零非令牌色） */}
      <Svg style={styles.fade} width="100%" height={FADE_HEIGHT}>
        <Defs>
          <LinearGradient id="sleepHeroFade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={tokens.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={tokens.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#sleepHeroFade)" />
      </Svg>
      <Image
        testID="sleep-hero"
        accessibilityLabel={t(`sleep.noise.${noise}`)}
        source={artwork}
        resizeMode="contain"
        style={styles.dial}
      />
      <View style={styles.titleBlock}>
        <Text testID="sleep-title" style={styles.title}>
          {t('sleep.title')}
        </Text>
        <Text testID="sleep-subtitle" style={styles.subtitle}>
          {t('sleep.subtitle')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    // 原型 390×180 头图按宽度弹性等比
    width: '100%',
    aspectRatio: 390 / 180,
    maxHeight: 206,
    overflow: 'hidden',
  },
  hero: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', opacity: 0.42 },
  dial: {
    position: 'absolute',
    right: '7%',
    top: '8%',
    height: '84%',
    aspectRatio: 1,
    borderRadius: tokens.radius.pill,
    borderWidth: 2,
    borderColor: tokens.line,
  },
  fade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: FADE_HEIGHT,
  },
  titleBlock: {
    position: 'absolute',
    left: tokens.space.xl,
    top: '32%',
    maxWidth: '48%',
    gap: tokens.space.xs,
  },
  title: {
    color: tokens.text,
    fontSize: tokens.fontSize.hero,
    fontWeight: '900',
    lineHeight: tokens.fontSize.hero * 1.1,
  },
  subtitle: {
    color: tokens.text,
    fontSize: tokens.fontSize.title,
    fontWeight: '500',
  },
});
