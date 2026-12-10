/**
 * 滚动契约回归测试（Android「页面不支持滚动」修复，20261210_android-scroll）
 *
 * 缺陷背景（用户反馈：Android 端好多页面拉不动）：
 *   ① A 类：`contentContainerStyle` 引用了带 `flex: 1` 的样式 → RN 不给 contentContainer 叠 base 样式，
 *      内容被钉死成一屏高，既无滚动范围，溢出部分又被 Android 裁掉（iOS 不裁剪 → 表现为「只有 Android 不滚」）；
 *   ② B 类：竖向 ScrollView 未声明 `style` → 高度由 Yoga 推导，Android 上按内容撑开并被父容器裁剪；
 *   ③ C 类：底部自绘 TabBar 绝对定位覆盖内容 → 底部 ~86px 的竖向手势被 TabBar 吞掉；
 *   ④ D 类：竖向 ScrollView 内嵌横向 ScrollView，Android 默认参与嵌套滚动仲裁 → 竖向手势被内层抢走。
 *
 * 本套件用「静态全量扫描 + 关键机制运行时断言」双口径守住上述契约：
 *   SC-1 全部竖向 ScrollView 均声明显式高度样式（style），且样式含 flex:1 / flexGrow:1；
 *   SC-2 全部 contentContainerStyle 引用的样式均不得含 `flex: 1`（钉死内容高度）；
 *   SC-3 底部 TabBar 容器 pointerEvents=box-none（底部手势穿透到下层 ScrollView）；
 *   SC-4 横向 ScrollView 声明 nestedScrollEnabled={false}（竖向手势交外层竖向容器）。
 */
import React from 'react';
import fs from 'fs';
import path from 'path';
import { ScrollView } from 'react-native';
import { render } from '../helpers/test-utils';
import { LanguageCards } from '../../src/moecat/ai/controls/LanguageCards';
import { MoeCatTabBar } from '../../src/moecat/nav/MoeCatTabBar';

const SRC_ROOT = path.resolve(__dirname, '../../src/moecat');

/** 递归列出全部 .tsx 源文件（排除测试目录，避免把用例自身纳入扫描） */
function listTsx(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : listTsx(full);
    }
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}

/**
 * 提取源文件里所有 `<ScrollView ...>` 标签体。
 * 不能用简单正则：属性值里含箭头函数（`=>`）会让 `>` 提前终止匹配，故按引号/花括号深度扫描。
 */
function scrollViewTags(src: string): string[] {
  const tags: string[] = [];
  const re = /<ScrollView\b/g;
  let matched: RegExpExecArray | null = re.exec(src);
  while (matched) {
    let i = matched.index + matched[0].length;
    let depth = 0;
    let quote: string | null = null;
    while (i < src.length) {
      const ch = src[i];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
      } else if (ch === '>' && depth === 0) {
        break;
      }
      i += 1;
    }
    tags.push(src.slice(matched.index, i + 1));
    matched = re.exec(src);
  }
  return tags;
}

/** 去掉源码注释（避免注释文本里的 `flex: 1` 字样被误判为真实样式声明） */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/** 取出样式表中某个键对应的样式块文本（按花括号配平） */
function styleBlock(src: string, key: string): string | null {
  const re = new RegExp(`\\b${key}:\\s*\\{`);
  const matched = re.exec(src);
  if (!matched) return null;
  let depth = 0;
  for (let i = matched.index + matched[0].length - 1; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) return src.slice(matched.index, i + 1);
    }
  }
  return null;
}

/** 取出属性值里引用的 styles.<key> 列表 */
function referencedStyleKeys(fragment: string): string[] {
  return Array.from(fragment.matchAll(/styles\.([A-Za-z0-9_]+)/g)).map((m) => m[1]);
}

describe('滚动契约（Android 可滚动性）', () => {
  test('SC-1 竖向 ScrollView 均声明显式高度样式，且样式含 flex:1 / flexGrow:1', () => {
    const offenders: string[] = [];
    for (const file of listTsx(SRC_ROOT)) {
      const src = stripComments(fs.readFileSync(file, 'utf8'));
      for (const tag of scrollViewTags(src)) {
        if (/\bhorizontal\b/.test(tag)) continue; // 横向容器由 SC-4 覆盖
        const styleRef = /style=\{([^}]*)\}/.exec(tag);
        if (!styleRef) {
          offenders.push(`${path.relative(SRC_ROOT, file)}: 竖向 ScrollView 未声明 style（高度靠推导 → Android 按内容撑开被裁剪）`);
          continue;
        }
        const keys = referencedStyleKeys(styleRef[1]);
        const blocks = keys.map((key) => styleBlock(src, key)).filter((b): b is string => Boolean(b));
        if (!blocks.some((b) => /flex\s*:\s*1|flexGrow\s*:\s*1/.test(b))) {
          offenders.push(`${path.relative(SRC_ROOT, file)}: style 引用 ${keys.join(',') || '(无)'}，缺 flex:1 / flexGrow:1`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test('SC-2 contentContainerStyle 引用样式不得含 flex: 1（会把内容钉死成一屏高 → 无滚动范围）', () => {
    const offenders: string[] = [];
    for (const file of listTsx(SRC_ROOT)) {
      const src = stripComments(fs.readFileSync(file, 'utf8'));
      for (const tag of scrollViewTags(src)) {
        const contentRef = /contentContainerStyle=\{([^}]*)\}/.exec(tag);
        if (!contentRef) continue;
        for (const key of referencedStyleKeys(contentRef[1])) {
          const block = styleBlock(src, key);
          if (block && /(^|[^A-Za-z])flex\s*:\s*1\b/.test(block)) {
            offenders.push(`${path.relative(SRC_ROOT, file)}: styles.${key} 含 flex: 1（内容高度被钉死 → Android 裁剪且不可滚）`);
          }
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  test('SC-3 底部 TabBar 容器 pointerEvents=box-none（底部手势穿透到下层 ScrollView）', async () => {
    const navigate = jest.fn();
    const navigation = {
      emit: jest.fn(() => ({ defaultPrevented: false })),
      navigate,
      dispatch: jest.fn(),
    };
    const state = {
      index: 0,
      routes: [{ key: 'home' }, { key: 'ai' }, { key: 'sleep' }, { key: 'me' }],
    };
    const tree = await render(
      // 组件声明为 BottomTabBarProps（另含 descriptors/insets），此处只关心 state/navigation 契约
      <MoeCatTabBar {...({ state, navigation } as any)} />,
    );
    // 容器不拦截触摸：底部空白区的竖向拖拽能落到下层 ScrollView
    expect(tree.root.findAll((n: any) => n.props?.pointerEvents === 'box-none').length).toBeGreaterThan(0);
    // box-none 不影响子节点命中：点击未聚焦的第 2 个 tab（AI）仍切页
    const pressables = tree.root.findAll((n: any) => typeof n.props?.onPress === 'function');
    expect(pressables.length).toBe(4);
    await pressables[1].props.onPress();
    expect(navigation.navigate).toHaveBeenCalledWith('ai');
  });

  test('SC-4 横向 ScrollView 声明 nestedScrollEnabled={false}（竖向手势交外层竖向容器）', async () => {
    const tree = await render(
      <LanguageCards
        options={[{ id: 'zh', name: '中文', icon: 'ai.language.zh' }]}
        language="zh"
        onSelect={() => {}}
      />,
    );
    const horizontal = tree.root.findAll(
      (n: any) => n.type === ScrollView && n.props?.horizontal === true,
    );
    expect(horizontal.length).toBeGreaterThan(0);
    for (const node of horizontal) {
      expect(node.props.nestedScrollEnabled).toBe(false);
    }
  });
});
