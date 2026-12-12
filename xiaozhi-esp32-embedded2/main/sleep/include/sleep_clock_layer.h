#pragma once

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <string>

#include "display_font.h"
#include "sleep_fx.h"

namespace app {

// 睡眠画布专用文字层。字形和阴影各占 4 bit，整块由表盘分配在 PSRAM。
// 不在动画帧上写字，避免还原脏区擦掉数字，也不把上一帧的字混进新帧。
struct SleepClockLayer {
  static constexpr int kWidth = 224;
  static constexpr int kHeight = 80;
  static constexpr int kLeft = (SFX_W - kWidth) / 2;
  static constexpr int kTop = 76;
  static constexpr int kRight = kLeft + kWidth;
  static constexpr int kBottom = kTop + kHeight;

  uint8_t mask[kWidth * kHeight];
  uint16_t output[kWidth * kHeight];

  static bool Intersects(const sfx_rect_t& r) {
    return r.x0 < kRight && r.y0 < kBottom && r.x1 > kLeft && r.y1 > kTop;
  }

  bool DrawLine(const char* text, int size, int center, int height) {
    // 按实际字形盒（含中文回落字体）居中，给描边留余量。
    for (; size >= 14; --size) {
      SetFontSize(size);
      int pen = 0, left = kWidth, right = 0, top = kHeight, bottom = -kHeight;
      for (int i = 0; text[i];) {
        const uint32_t cp = utf8_next(text, &i);
        if (cp == ' ') {
          pen += size / 2;
          continue;
        }
        lv_font_t* font = resolve_font(cp);
        lv_font_glyph_dsc_t glyph = {};
        if (!font || !lv_font_get_glyph_dsc(font, &glyph, cp, 0)) return false;
        left = std::min(left, pen + glyph.ofs_x);
        right = std::max(right, pen + glyph.ofs_x + glyph.box_w);
        top = std::min(top, -glyph.ofs_y - glyph.box_h);
        bottom = std::max(bottom, -glyph.ofs_y);
        pen += glyph.adv_w;
      }
      if (right - left > kWidth - 6 || bottom - top > height) continue;
      pen = (kWidth - (right - left)) / 2 - left;
      const int baseline = center - (bottom - top) / 2 - top;
      auto store = [](uint8_t* pixel, uint8_t, uint8_t, uint8_t, uint8_t a) {
        *pixel = std::max(*pixel, a);
      };
      for (int i = 0; text[i];) {
        const uint32_t cp = utf8_next(text, &i);
        if (cp == ' ') {
          pen += size / 2;
        } else {
          blit_glyph(cp, pen, baseline, 0xffffff, 1, mask, kWidth, kHeight, store);
          pen += font_adv_px(cp, 1);
        }
      }
      return true;
    }
    return false;
  }

  bool Prepare(const std::string& text) {
    std::memset(mask, 0, sizeof(mask));
    const size_t split = text.find('\n');
    const bool time_ok = DrawLine(text.substr(0, split).c_str(), 46, 23, 40);
    const bool date_ok = split == std::string::npos ||
                         DrawLine(text.c_str() + split + 1, 21, 61, 24);
    // 仅在文本变动时计算浅黑色描边，保持灯光、雨滴和闪电之上的白字对比度。
    for (int y = 1; y < kHeight - 1; ++y) {
      for (int x = 1; x < kWidth - 1; ++x) {
        const int i = y * kWidth + x;
        int coverage = 0;
        for (int dy = -1; dy <= 1; ++dy) {
          for (int dx = -1; dx <= 1; ++dx) {
            coverage = std::max(coverage, mask[i + dy*kWidth + dx] & 15);
          }
        }
        mask[i] |= ((coverage * 10 + 7) / 15) << 4;
      }
    }
    return time_ok && date_ok;
  }

  // 使用当前动画底色，仅合成有字或阴影的像素。源帧始终保持干净。
  const uint16_t* Composite(const uint16_t* frame, bool visible) {
    for (int y = 0; y < kHeight; ++y) {
      const uint16_t* src = frame + (kTop + y) * SFX_W + kLeft;
      uint16_t* dst = output + y * kWidth;
      std::memcpy(dst, src, kWidth * sizeof(uint16_t));
      if (!visible) continue;
      for (int x = 0; x < kWidth; ++x) {
        const int m = mask[y * kWidth + x];
        if (!m) continue;
        const int a = m & 15;
        const int bg = (15 - (m >> 4)) * (15 - a);
        const int p = dst[x];
        const int r = ((p >> 11) * bg + 465 * a + 112) / 225;
        const int g = (((p >> 5) & 63) * bg + 945 * a + 112) / 225;
        const int b = ((p & 31) * bg + 465 * a + 112) / 225;
        dst[x] = static_cast<uint16_t>((r << 11) | (g << 5) | b);
      }
    }
    return output;
  }
};

}  // namespace app
