// IP-9 静态装配断言（20261208_dirty-region-push，AC-33/34）。
// 读真实固件源码 moe_display.cc 做静态断言（非测试内手定义），兑现 integration-test.md
// IT-9 的「装配同构声明」：断言锚生产真实路径，不以假面板替代。
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

#include "unity.h"

namespace {

std::string ReadFile(const std::string& path) {
    std::ifstream f(path);
    if (!f.is_open()) return std::string();
    std::ostringstream ss;
    ss << f.rdbuf();
    return ss.str();
}

bool Contains(const std::string& haystack, const std::string& needle) {
    return haystack.find(needle) != std::string::npos;
}

int CountOccurrences(const std::string& haystack, const std::string& needle) {
    if (needle.empty()) return 0;
    int n = 0;
    size_t pos = 0;
    while ((pos = haystack.find(needle, pos)) != std::string::npos) {
        ++n;
        pos += needle.size();
    }
    return n;
}

#ifndef PROJ_ROOT
#error "PROJ_ROOT 未定义（CMake 应注入源码根路径）"
#endif

std::string ReadDisplaySource() {
    return ReadFile(std::string(PROJ_ROOT) + "/components/board_moe/moe_display.cc");
}

// 取某成员函数体切片：从签名出现处到下一个顶层 "void Gc9b72DisplayDevice::"（或文件尾）。
std::string FuncBody(const std::string& src, const std::string& signature) {
    const size_t begin = src.find(signature);
    if (begin == std::string::npos) return std::string();
    const size_t next = src.find("\nvoid Gc9b72DisplayDevice::", begin + signature.size());
    return src.substr(begin, next == std::string::npos ? std::string::npos : next - begin);
}

// 源码可读（防“路径错导致空字符串全绿”的假阳性）。
void test_IP9_source_readable(void) {
    const std::string src = ReadDisplaySource();
    TEST_ASSERT_TRUE_MESSAGE(!src.empty(), "moe_display.cc 读取失败（PROJ_ROOT 路径错误？）");
}

// AC-33：FlushFrameRect 覆写入口在位。
void test_AC_33_flush_frame_rect_override_in_place(void) {
    TEST_ASSERT_TRUE(Contains(ReadDisplaySource(), "Gc9b72DisplayDevice::FlushFrameRect(int x1"));
}

// AC-33：全屏矩形（首帧/清屏帧）恒走整帧 PushFrame。
void test_AC_33_fullscreen_always_full_frame(void) {
    const std::string body = FuncBody(ReadDisplaySource(), "Gc9b72DisplayDevice::FlushFrameRect(int x1");
    TEST_ASSERT_TRUE(Contains(body, "rx1 == 0 && ry1 == 0 && rx2 == width_ && ry2 == height_"));
    TEST_ASSERT_TRUE(Contains(body, "PushFrame();"));
}

// AC-33/34：无安全窗口回退整帧 PushFrame（回退分支在位且调 PushFrame）。
void test_AC_33_fallback_branch_calls_push_frame(void) {
    const std::string body = FuncBody(ReadDisplaySource(), "Gc9b72DisplayDevice::FlushFrameRect(int x1");
    TEST_ASSERT_TRUE(Contains(body, "kFallbackFullFrame"));
    // FlushFrameRect 体内 PushFrame 至少出现 2 次（全屏分支 + 回退分支）。
    TEST_ASSERT_TRUE(CountOccurrences(body, "PushFrame();") >= 2);
}

// AC-33：局部推送循环内无 TE 等待（块间连续写完；片级 TE 对齐为 20261101 血泪根因）。
void test_AC_33_push_loop_has_no_te_wait(void) {
    const std::string body = FuncBody(ReadDisplaySource(), "Gc9b72DisplayDevice::PushRectLocked");
    TEST_ASSERT_TRUE_MESSAGE(!body.empty(), "PushRectLocked 函数体未找到");
    TEST_ASSERT_EQUAL_INT(0, CountOccurrences(body, "xSemaphoreTake"));
    TEST_ASSERT_EQUAL_INT(0, CountOccurrences(body, "WaitTearingEdge"));
}

// AC-33：DMA 源恒为内部 SRAM 中转块 refresh_block_（不直交 PSRAM）。
void test_AC_33_dma_source_is_refresh_block(void) {
    const std::string body = FuncBody(ReadDisplaySource(), "Gc9b72DisplayDevice::PushRectLocked");
    TEST_ASSERT_TRUE(Contains(body, "PushPixels(x1, y, x2, y + rows, refresh_block_)"));
}

// AC-34：块失败仅告警 break（不重试死循环、不阻塞看门狗）。
void test_AC_34_block_failure_breaks_current_frame(void) {
    const std::string body = FuncBody(ReadDisplaySource(), "Gc9b72DisplayDevice::PushRectLocked");
    TEST_ASSERT_TRUE(Contains(body, "ESP_LOGW"));
    TEST_ASSERT_TRUE(Contains(body, "break;"));
}

// AC-34：局部/整帧/回退观测计数日志在位。
void test_AC_34_push_stats_log_in_place(void) {
    const std::string src = ReadDisplaySource();
    TEST_ASSERT_TRUE(Contains(src, "局部送显统计"));
    TEST_ASSERT_TRUE(Contains(src, "rect_push_count_"));
    TEST_ASSERT_TRUE(Contains(src, "rect_fallback_count_"));
}

// AC-33：整帧路径 TE 等待唯一（PushFrame 体内恰 1 次 WaitTearingEdge）+ 局部 FlushFrameRect
// 体内 TE 等待仅在决策点（≤2：晚窗 1 + 早窗 1），无片级 TE。
void test_AC_33_te_wait_only_at_decision_points(void) {
    const std::string src = ReadDisplaySource();
    const std::string push = FuncBody(src, "Gc9b72DisplayDevice::PushFrame()");
    const std::string rect = FuncBody(src, "Gc9b72DisplayDevice::FlushFrameRect(int x1");
    TEST_ASSERT_EQUAL_INT(1, CountOccurrences(push, "WaitTearingEdge()"));
    TEST_ASSERT_TRUE(CountOccurrences(rect, "WaitTearingEdge()") <= 2);
}

}  // namespace

// Unity(C 链接)要求 setUp/tearDown 为外部可见符号，须置于匿名 namespace 外 + extern "C"。
extern "C" void setUp(void) {}
extern "C" void tearDown(void) {}

int main(void) {
    UNITY_BEGIN();
    RUN_TEST(test_IP9_source_readable);
    RUN_TEST(test_AC_33_flush_frame_rect_override_in_place);
    RUN_TEST(test_AC_33_fullscreen_always_full_frame);
    RUN_TEST(test_AC_33_fallback_branch_calls_push_frame);
    RUN_TEST(test_AC_33_push_loop_has_no_te_wait);
    RUN_TEST(test_AC_33_dma_source_is_refresh_block);
    RUN_TEST(test_AC_34_block_failure_breaks_current_frame);
    RUN_TEST(test_AC_34_push_stats_log_in_place);
    RUN_TEST(test_AC_33_te_wait_only_at_decision_points);
    return UNITY_END();
}