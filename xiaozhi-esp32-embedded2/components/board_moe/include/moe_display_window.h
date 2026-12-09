// moe_display_window.h — moe 板窗口化局部送显判定（20261208_dirty-region-push，AC-32）。
//
// 零依赖纯逻辑（不引任何 IDF / RTOS / 框架头，host 可直接编译进 Unity 单元测试，
// test/display_window/）。判定语义见 specs/specs/board-moe/specify/
// xiaozhi-esp32-embedded2-api.md §11 C-窗口判定纯函数：
//   单线 SPI 40MHz 下行写入（180µs/行，含 1.25 保守系数）慢于面板扫描（46µs/行，
//   60Hz 标称 16667µs/360 行）约 3.9 倍 —— 整帧写入必然被扫描线追上（AC-24 撕裂根因）；
//   局部脏区唯一的无撕裂机会是让写入全程避开扫描线：
//     kEarlyWindow         TE 后立即写，写入总时长 < 扫描线到达脏区顶部 y0 的时刻
//                          （适配底部/偏下小脏区：扫描到达前已写完）；
//     kLateWindow          等扫描线越过脏区底部 y1 + 调度边距后再写，且须在下一次 TE
//                          （帧周期）前写完（适配顶部/偏上小脏区）；
//     kFallbackFullFrame   两窗均放不下（整屏 / 大脏区 / 异常输入）→ 回退既有整帧
//                          PushFrame 路径（AC-24 形态①，保守方向恒为多回退不冒险）。
// 决策由 Gc9b72DisplayDevice::FlushFrameRect 每帧调用一次（AC-33）；判定只读输入、
// 无副作用、不持有面板状态。DEC-1 裁定参数（2026-12-08）：
//   扫描周期 60Hz 标称 / 行写入 144µs×1.25 / 晚窗调度边距 ≥1ms（vTaskDelay 毫秒粒度，DEC-2）。
#pragma once

namespace board_moe {

// DEC-1 默认参数（编译期常量，host 单测锁定取值）。
constexpr int kPanelRows = 360;            // GC9B72 面板行数（360×360 圆屏）
constexpr int kScanPeriodUs = 16667;       // 面板扫描周期：60Hz 标称（未实测，U-1，真机可收紧）
constexpr int kRowWriteUs = 180;           // 行写入时间：144µs 理论值 ×1.25 保守系数（含块命令开销/调度抖动）
constexpr int kLateWindowMarginUs = 1000;  // 晚窗调度边距：扫描越过脏区后再留 ≥1ms（vTaskDelay 毫秒粒度）

// 窗口决策三择一（AC-33 送显形态选择）。
enum class DirtyWindow {
    kEarly,              // TE 后立即写（须在扫描线到达 y0 前写完）
    kLate,               // 扫描越过 y1 + 边距后延迟写（须在下一次 TE 前写完）
    kFallbackFullFrame,  // 回退整帧 PushFrame（无安全窗口 / 异常输入）
};

// 判定结果：决策 + 晚窗延迟量（µs，仅 kLate 有意义，其余恒 0）。
struct DirtyWindowDecision {
    DirtyWindow mode;
    int late_delay_us;
};

// 窗口判定纯函数：输入脏矩形行范围 [y0, y1)（面板坐标，开区间端点语义同框架
// FlushFrameRect）、面板几何与速率参数，输出三择一决策。
// 全参数形态（host 测试注入自定义面板/速率用）。
inline DirtyWindowDecision MoeDecideDirtyWindow(int y0, int y1, int panel_rows, int scan_period_us,
                                                 int row_write_us, int late_margin_us) {
    // 异常/非法输入一律回退整帧（保守方向：多回退、不冒险）。
    if (panel_rows <= 0 || scan_period_us <= 0 || row_write_us <= 0 || late_margin_us < 0) {
        return {DirtyWindow::kFallbackFullFrame, 0};
    }
    if (y0 < 0 || y1 <= y0 || y1 > panel_rows) {
        return {DirtyWindow::kFallbackFullFrame, 0};
    }

    const int rows_dirty = y1 - y0;
    const int write_us = rows_dirty * row_write_us;
    // 行扫描时间（µs/行，整数除法向下取整——保守方向：把扫描估快一点、把窗口收窄一点）。
    const int row_scan_us = scan_period_us / panel_rows;

    // 早窗：写入在扫描线到达脏区顶部 y0 前完成（扫描尚未进入脏区 ⇒ 全程无重叠）。
    if (write_us < y0 * row_scan_us) {
        return {DirtyWindow::kEarly, 0};
    }

    // 晚窗：等扫描越过脏区底部 y1 + 调度边距后写，写入须在下一次 TE 前完成。
    const int late_delay_us = y1 * row_scan_us + late_margin_us;
    if (late_delay_us + write_us < scan_period_us) {
        return {DirtyWindow::kLate, late_delay_us};
    }

    // 两窗均放不下（含整屏脏区：晚窗 delay ≥ 帧周期）→ 回退整帧。
    return {DirtyWindow::kFallbackFullFrame, 0};
}

// 默认参数形态（生产调用：DEC-1 常量）。
inline DirtyWindowDecision MoeDecideDirtyWindow(int y0, int y1) {
    return MoeDecideDirtyWindow(y0, y1, kPanelRows, kScanPeriodUs, kRowWriteUs, kLateWindowMarginUs);
}

}  // namespace board_moe