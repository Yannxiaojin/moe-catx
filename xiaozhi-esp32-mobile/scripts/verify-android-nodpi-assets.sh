#!/usr/bin/env bash
# 断言：release APK 内全部 JS 静态图（drawable/src_assets_*）都带 nodpi 变体。
#
# 背景（缺陷驱动补测，本缺陷无法用 Jest 覆盖——发生在 Android 构建期资源密度上）：
#   Metro 产出的 JS 静态图固定落在 drawable-mdpi（1x）。Android 高密度屏匹配不到
#   xhdpi+ 变体 → 回退 mdpi，而 BitmapDrawable 的固有尺寸按
#   (bitmapWidth + targetDensity) / density 计算，849px 的 1x 图在 3x 屏上只算约 2dp 宽；
#   Image 的 resizeMode="cover"（CENTER_CROP）便按这个极小固有尺寸裁切 →
#   图只剩左上角一小块并放大失焦（现象：首页 hero 的小泡泡猫被裁出画面，
#   而 Web 端 1px=1px 正常）。
#   修复：android/app/build.gradle 把静态图复制为无密度限定（nodpi）变体并注册为 res 源目录。
#   本脚本即为该修复的回归防线：缺 nodpi 变体即判失败。
#
# 用法：scripts/verify-android-nodpi-assets.sh [apk路径]
#   默认校验 android/app/build/outputs/apk/release/app-release.apk
# 退出码：0 = 通过；1 = 回归（存在缺 nodpi 变体的静态图）；2 = 环境/产物缺失
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APK="${1:-$ROOT/android/app/build/outputs/apk/release/app-release.apk}"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"

if [ ! -f "$APK" ]; then
    echo "未找到 APK：$APK" >&2
    echo "请先构建：cd android && ./gradlew :app:assembleRelease" >&2
    exit 2
fi

AAPT2="$(ls -d "$SDK"/build-tools/*/aapt2 2>/dev/null | tail -1 || true)"
if [ -z "$AAPT2" ]; then
    echo "未找到 aapt2（检查 ANDROID_HOME：$SDK）" >&2
    exit 2
fi

"$AAPT2" dump resources "$APK" | python3 -c '
import re
import sys

text = sys.stdin.read()
# 每个资源条目形如：resource 0x7f0700f7 drawable/src_assets_xxx\n  (mdpi) ...\n  (nodpi) ...
blocks = re.findall(
    r"resource 0x[0-9a-f]+ (drawable/src_assets_\S+)(.*?)(?=\n    resource |\Z)",
    text,
    re.S,
)
if not blocks:
    print("FAIL: APK 内未找到任何 JS 静态图资源条目（drawable/src_assets_*）")
    sys.exit(1)

missing = [name for name, body in blocks if "(nodpi)" not in body]
if missing:
    print(f"FAIL: {len(missing)}/{len(blocks)} 个 JS 静态图缺少 nodpi 变体")
    print("      → Android 高密度屏会回退 drawable-mdpi，cover 裁切后只剩图片局部（丢图）")
    for name in missing[:10]:
        print("      -", name)
    sys.exit(1)

print(f"PASS: {len(blocks)} 个 JS 静态图均带 nodpi 变体（Android 与 Web 裁切语义一致）")
'
