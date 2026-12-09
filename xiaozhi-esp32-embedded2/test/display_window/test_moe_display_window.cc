// AC-32 派生单测：moe 板局部送显窗口判定（20261208_dirty-region-push）。
//
// 判定语义（api §11 C-窗口判定纯函数，DEC-1 参数：60Hz 标称 16667µs / 行写入 144µs×1.25=180µs
// 保守系数 / 晚窗调度边距 1000µs；行扫描 16667/360=46µs，扫描快于写入约 3.9 倍）：
//   kEarlyWindow  = TE 后立即写，写入须在扫描线到达脏区顶部 y0 前完成（适配底部/偏下小脏区）；
//   kLateWindow   = 等扫描越过脏区底部 y1 + 边距后再写，须在下一次 TE 前写完（适配顶部/偏上小脏区）；
//   kFallbackFullFrame = 两窗均不成立（整屏/大脏区/中部放不下/异常输入）→ 回退整帧。
// 保守方向恒为「多回退、不冒险」。
#include "moe_display_window.h"

#include "unity.h"

using board_moe::DirtyWindow;
using board_moe::DirtyWindowDecision;
using board_moe::MoeDecideDirtyWindow;

extern "C" void setUp(void) {}
extern "C" void tearDown(void) {}

// DEC-1 默认参数一致性与常量在位。
void test_AC_32_default_constants_match_dec1(void) {
    TEST_ASSERT_EQUAL_INT(360, board_moe::kPanelRows);
    TEST_ASSERT_EQUAL_INT(16667, board_moe::kScanPeriodUs);
    TEST_ASSERT_EQUAL_INT(180, board_moe::kRowWriteUs);
    TEST_ASSERT_EQUAL_INT(1000, board_moe::kLateWindowMarginUs);
}

// 底部小脏区（y0=340，20 行）：写入 3.6ms < 扫描到达 y0 需 15.64ms → 早窗（立即写）。
void test_AC_32_bottom_dirty_early_window(void) {
    const DirtyWindowDecision d = MoeDecideDirtyWindow(340, 360, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kEarly), static_cast<int>(d.mode));
    TEST_ASSERT_EQUAL_INT(0, d.late_delay_us);
}

// 中上部小脏区（y0=100，20 行）：写入 3.6ms < 扫描到达需 4.6ms → 早窗（眨眼/口型典型）。
void test_AC_32_upper_small_dirty_early_window(void) {
    const DirtyWindowDecision d = MoeDecideDirtyWindow(100, 120, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kEarly), static_cast<int>(d.mode));
}

// 顶部小脏区（y0=10，20 行）：写入 3.6ms > 扫描到达需 0.46ms（早窗放不下）；
// 晚窗 delay = 30*46+1000 = 2380µs，总 2380+3600 = 5980µs < 16667µs → 晚窗。
void test_AC_32_top_dirty_late_window(void) {
    const DirtyWindowDecision d = MoeDecideDirtyWindow(10, 30, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kLate), static_cast<int>(d.mode));
    TEST_ASSERT_EQUAL_INT(2380, d.late_delay_us);
    // 晚窗整体须在下一次 TE（帧周期）前完成。
    TEST_ASSERT_TRUE(d.late_delay_us + (30 - 10) * 180 < 16667);
}

// 中部大脏区（y0=150..260，110 行）：早窗 19.8ms > 6.9ms 否；晚窗 12.96+1+19.8=33.76ms > 16.7ms 否 → 回退整帧。
void test_AC_32_mid_large_dirty_fallback(void) {
    const DirtyWindowDecision d = MoeDecideDirtyWindow(150, 260, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kFallbackFullFrame), static_cast<int>(d.mode));
    TEST_ASSERT_EQUAL_INT(0, d.late_delay_us);
}

// 整屏脏区恒回退（首帧/清屏帧语义）。
void test_AC_32_fullscreen_fallback(void) {
    const DirtyWindowDecision d = MoeDecideDirtyWindow(0, 360, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kFallbackFullFrame), static_cast<int>(d.mode));
}

// 早窗临界值：write == y0*46 边界两侧（y0=78 → 3588 < 3600 转晚窗；y0=80 → 3680 > 3600 早窗）。
void test_AC_32_early_window_boundary(void) {
    const DirtyWindowDecision early = MoeDecideDirtyWindow(80, 100, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kEarly), static_cast<int>(early.mode));

    const DirtyWindowDecision late = MoeDecideDirtyWindow(78, 98, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kLate), static_cast<int>(late.mode));
    TEST_ASSERT_EQUAL_INT(98 * 46 + 1000, late.late_delay_us);
}

// 晚窗临界：脏区底部逼近屏底（y1=359，10 行）时剩余时间不足 → 回退。
void test_AC_32_late_window_exhausted_fallback(void) {
    // y1=359：delay = 359*46+1000 = 17514 ≥ 16667 → 晚窗放不下；早窗 10 行 1.8ms < 358*46? y0=349 → 16054 → 早窗成立。
    // 构造一个早窗也放不下的底部深窄场景：y0=358, y1=360（2 行）：write=360 < 358*46=16468 → 早窗。
    // 换中偏下：y0=340, y1=360 走早窗；为验证晚窗耗尽单独取 y0=200, y1=355（155 行）：
    //   早窗 write=27900 > 200*46=9200 否；晚窗 delay=355*46+1000=17330 ≥ 16667 否 → 回退。
    const DirtyWindowDecision d = MoeDecideDirtyWindow(200, 355, 360, 16667, 180, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kFallbackFullFrame), static_cast<int>(d.mode));
}

// 异常输入一律回退（保守方向）：空区间 / 负值 / 越界 / 非法参数。
void test_AC_32_invalid_input_fallback(void) {
    struct Case { int y0, y1, rows, scan, roww, margin; };
    const Case cases[] = {
        {20, 20, 360, 16667, 180, 1000},   // 空区间
        {30, 10, 360, 16667, 180, 1000},   // 逆序
        {-5, 30, 360, 16667, 180, 1000},   // 负 y0
        {10, 400, 360, 16667, 180, 1000},  // 越界 y1
        {10, 30, 0, 16667, 180, 1000},     // 非法面板行数
        {10, 30, 360, 0, 180, 1000},       // 非法扫描周期
        {10, 30, 360, 16667, 0, 1000},     // 非法行写时间
    };
    for (const Case& c : cases) {
        const DirtyWindowDecision d = MoeDecideDirtyWindow(c.y0, c.y1, c.rows, c.scan, c.roww, c.margin);
        TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kFallbackFullFrame), static_cast<int>(d.mode));
        TEST_ASSERT_EQUAL_INT(0, d.late_delay_us);
    }
}

// 自定义参数注入（不同面板几何/速率复用同一判定）：2 倍行写时间下原早窗场景转晚窗。
void test_AC_32_custom_params_injection(void) {
    // y0=100，20 行，行写 360µs（写 7.2ms > 扫描到达 4.6ms）→ 早窗否；晚窗 2380+7200=9580 < 16667 → 晚窗。
    const DirtyWindowDecision d = MoeDecideDirtyWindow(100, 120, 360, 16667, 360, 1000);
    TEST_ASSERT_EQUAL_INT(static_cast<int>(DirtyWindow::kLate), static_cast<int>(d.mode));
    TEST_ASSERT_EQUAL_INT(120 * 46 + 1000, d.late_delay_us);
}

int main(void) {
    UNITY_BEGIN();
    RUN_TEST(test_AC_32_default_constants_match_dec1);
    RUN_TEST(test_AC_32_bottom_dirty_early_window);
    RUN_TEST(test_AC_32_upper_small_dirty_early_window);
    RUN_TEST(test_AC_32_top_dirty_late_window);
    RUN_TEST(test_AC_32_mid_large_dirty_fallback);
    RUN_TEST(test_AC_32_fullscreen_fallback);
    RUN_TEST(test_AC_32_early_window_boundary);
    RUN_TEST(test_AC_32_late_window_exhausted_fallback);
    RUN_TEST(test_AC_32_invalid_input_fallback);
    RUN_TEST(test_AC_32_custom_params_injection);
    return UNITY_END();
}