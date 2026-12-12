#!/bin/sh
# 从两张母版生成“母版五官变化”素材：sh build_face.sh [输出目录]
# 默认输出到 ../preview/public/assets/face（预览直接使用）。中间文件放在临时目录，约 600MB，跑完自动删除。
# 需要：python3、numpy、scipy、Pillow。
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${1:-$HERE/../preview/public/assets/face}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cp "$HERE/母版_睁眼_1254.png" "$WORK/open_src.png"
cp "$HERE/母版_闭眼_1254.png" "$WORK/closed_src.png"
cp "$HERE/星星眼_1254.png" "$WORK/star_src.png"
cp "$HERE/爱心眼_1254.png" "$WORK/love_src.png"
cp "$HERE/害羞_1254.png" "$WORK/shy_src.png"
cp "$HERE/委屈_1254.png" "$WORK/sad_src.png"
cp "$HERE/发呆_1254.png" "$WORK/confused_src.png"
cp "$HERE/生气_1254.png" "$WORK/angry_src.png"
cp "$HERE/困困_1254.png" "$WORK/sleepy_src.png"
cp "$HERE/开心笑_1254.png" "$WORK/happy_src.png"
cp "$HERE/睡觉_1254.png" "$WORK/sleep_src.png"
cp "$HERE/聆听_1254.png" "$WORK/listen_src.png"
cp "$HERE/低电量_1254.png" "$WORK/lowbat_src.png"
cp "$HERE/左眨眼_1254.png" "$WORK/winkl_src.png"
cp "$HERE/右眨眼_1254.png" "$WORK/winkr_src.png"
cp "$HERE/眩晕_1254.png" "$WORK/dizzy_src.png"
cp "$HERE/说话嘴型_1536.png" "$WORK/talk_src.png"
cd "$WORK"
for s in 1_geom 2_skin 3_layers 4_mouths 4c_talk 4b_variants; do echo "== $s"; python3 "$HERE/scripts/$s.py"; done
echo "== 5_export"
mkdir -p "$OUT"
FACE_OUT="$OUT" MASTER360="$HERE/../step02/master_360.png" python3 "$HERE/scripts/5_export.py"
echo "完成：$OUT"
