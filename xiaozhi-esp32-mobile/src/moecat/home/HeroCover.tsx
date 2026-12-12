/**
 * Hero 通栏图（owner 20261102_moecat-home）。
 *
 * 为什么不用 <Image resizeMode="cover">：Android 端对静态 drawable 的缩放语义不可控——
 * 即使经 nodpi 修正后图片以真实像素 1:1 进包（scripts/patch-android-nodpi-assets.mjs），
 * 真机仍观测到按 1:1 左上绘制、主体被裁出画面（缩放模式相当于 none，而非 cover）；
 * Web 端同一 prop 却是标准 CSS object-fit: cover。两端行为不一致且原生侧不可控，
 * 故把缩放语义从 RN Image 的 scaleType 手里拿回来，自己计算几何：
 *   - 缩放比 = max(视图宽/图宽, 视图高/图高)（即 CSS object-fit: cover 口径）；
 *   - 定位偏移 = 溢出量 × object-position（原型 Main.dc.html 口径 60% 30%）；
 *   - 外层 overflow hidden 裁剪 → Android/Web 与设计原型三者一致。
 * 离线形态（home-hero-offline.jpg）与在线图同尺寸，共用同一几何。
 */
import React from 'react';
import { Image, ImageSourcePropType, StyleSheet, View, useWindowDimensions } from 'react-native';

/** 原型 object-position（Main.dc.html hero：object-position: 60% 30%） */
const OBJECT_POSITION = { x: 0.6, y: 0.3 };

/**
 * hero 素材固有像素（home-hero.jpg / home-hero-offline.jpg 同为 849×770，设计源固定）。
 * 不走 Image.resolveAssetSource：其可用性在 native/jest/web 三端不一致，索性显式声明。
 */
const HERO_SIZE = { width: 849, height: 770 };

export interface HeroCoverGeometry {
  /** 绘制宽度（px 逻辑值） */
  drawWidth: number;
  /** 绘制高度（px 逻辑值） */
  drawHeight: number;
  /** 绘制左偏移（负值 = 图片左缘在视图左缘之外） */
  left: number;
  /** 绘制上偏移 */
  top: number;
}

/**
 * 纯函数：按 CSS object-fit: cover + object-position 口径计算绘制几何。
 * 单测锚点（L1 纯逻辑）：cover 取较大缩放比、偏移按 object-position 分配溢出量。
 */
export function computeHeroCoverGeometry(
  imgWidth: number,
  imgHeight: number,
  viewWidth: number,
  viewHeight: number,
): HeroCoverGeometry {
  const scale = Math.max(viewWidth / imgWidth, viewHeight / imgHeight);
  const drawWidth = imgWidth * scale;
  const drawHeight = imgHeight * scale;
  return {
    drawWidth,
    drawHeight,
    left: -(drawWidth - viewWidth) * OBJECT_POSITION.x,
    top: -(drawHeight - viewHeight) * OBJECT_POSITION.y,
  };
}

export interface HeroCoverProps {
  /** 图片来源（asset() 产出：native 资源 id / web URL；离线态传 home.offline.illustration） */
  source: ImageSourcePropType;
  /** 通栏高度（在线 420 / 离线 400，与原型一致） */
  height: number;
  testID?: string;
}

export function HeroCover({ source, height, testID }: HeroCoverProps): React.ReactElement {
  const { width: viewWidth } = useWindowDimensions();
  const { drawWidth, drawHeight, left, top } = computeHeroCoverGeometry(
    HERO_SIZE.width,
    HERO_SIZE.height,
    viewWidth,
    height,
  );
  return (
    <View style={[styles.canvas, { height }]} testID={testID ? `${testID}-canvas` : undefined}>
      <Image
        source={source}
        style={[styles.image, { left, top, width: drawWidth, height: drawHeight }]}
        testID={testID}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: { position: 'absolute', left: 0, right: 0, top: 0, overflow: 'hidden' },
  image: { position: 'absolute' },
});
