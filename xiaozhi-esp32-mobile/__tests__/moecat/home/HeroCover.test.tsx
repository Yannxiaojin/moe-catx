/**
 * HeroCover 单测（owner 20261102_moecat-home）。
 * 覆盖两层：L1 纯逻辑（cover 几何计算，Android/Web/原型三方一致的锚点）+ 渲染冒烟（testID 挂载）。
 * 背景：Android 端 RN Image 的缩放管线不可控（真机观测到 1:1 左上绘制、主体被裁出画面），
 * hero 改为自算 cover 几何 + 显式定位，本测试锁住该几何口径不被回归破坏。
 */
import React from 'react';
import { act, create } from 'react-test-renderer';
import { Dimensions } from 'react-native';
import { computeHeroCoverGeometry, HeroCover } from '../../../src/moecat/home/HeroCover';

describe('computeHeroCoverGeometry（cover + object-position 60%/30%）', () => {
  it('图比视图更宽时按高主导缩放（垂直无溢出，水平溢出按 60% 分配）', () => {
    // 真机口径：图 849×770、视图 393×420 → scale = 420/770 ≈ 0.5455
    const g = computeHeroCoverGeometry(849, 770, 393, 420);
    expect(g.drawHeight).toBeCloseTo(420);
    expect(g.drawWidth).toBeCloseTo(849 * (420 / 770));
    const overflowX = 849 * (420 / 770) - 393;
    expect(g.left).toBeCloseTo(-overflowX * 0.6);
    expect(g.top).toBeCloseTo(0);
  });

  it('图比视图更高时按宽主导缩放（水平无溢出，垂直溢出按 30% 分配）', () => {
    const g = computeHeroCoverGeometry(100, 100, 200, 100);
    expect(g.drawWidth).toBeCloseTo(200);
    expect(g.drawHeight).toBeCloseTo(200);
    expect(g.left).toBeCloseTo(0);
    expect(g.top).toBeCloseTo(-100 * 0.3);
  });

  it('视图与图完全同比例时零偏移', () => {
    const g = computeHeroCoverGeometry(849, 770, 849, 770);
    expect(g.left).toBeCloseTo(0);
    expect(g.top).toBeCloseTo(0);
    expect(g.drawWidth).toBeCloseTo(849);
    expect(g.drawHeight).toBeCloseTo(770);
  });
});


// 临时诊断：透印 React 渲染期被吞掉的 console.error
const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  // eslint-disable-next-line no-console
  console.log('[render-error]', ...args);
  origConsoleError(...args);
};

describe('HeroCover 渲染', () => {
  it('以显式几何绘制 hero 图并挂载 testID（home-hero / home-hero-canvas）', () => {
    // useWindowDimensions 在 preset mock 下会触发一次窗口尺寸更新，须包进 act
    let tree: ReturnType<typeof create> | undefined;
    act(() => {
      tree = create(
        <HeroCover
          source={{ uri: 'hero.jpg', width: 849, height: 770 }}
          height={420}
          testID="home-hero"
        />,
      );
    });
    const ids = tree?.root
      .findAll((node) => typeof node.props.testID === 'string')
      .map((node) => node.props.testID as string);
    expect(ids).toContain('home-hero');
    expect(ids).toContain('home-hero-canvas');
    // Image 上必须带显式宽高（缩放语义不交给 RN Image 的 scaleType）；
    // 按节点类型匹配，避免命中 testID 透传的 HeroCover 根实例
    const image = tree?.root.findAll(
      (node) => (node.type as unknown) === 'Image' && node.props.testID === 'home-hero',
    )[0];
    expect(image).toBeTruthy();
    const rawStyle = image?.props.style as unknown;
    const style = Array.isArray(rawStyle)
      ? Object.assign({}, ...(rawStyle as Record<string, unknown>[]))
      : (rawStyle as Record<string, unknown>);
    // 期望值与组件同源：从 Dimensions 取同一窗口宽度动态计算（不硬编码 jest 环境屏幕参数）
    const viewWidth = Dimensions.get('window').width;
    const expectedScale = Math.max(viewWidth / 849, 420 / 770);
    expect(style.width as number).toBeCloseTo(849 * expectedScale);
    expect(style.height as number).toBeCloseTo(770 * expectedScale);
    expect(style.top as number).toBeCloseTo(-(770 * expectedScale - 420) * 0.3);
  });
});
