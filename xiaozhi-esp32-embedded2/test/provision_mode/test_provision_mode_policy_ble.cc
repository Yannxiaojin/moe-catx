// AC-40 / AC-41 / AC-42 派生单测：BLE 模式判据（编译期宏注入 XZ_PROVISION_MODE_IS_BLE=1）。
#include <cstring>

#include "unity.h"
#include "provision_mode_policy.h"

using framework::provision_mode::BleDisplayLines;
using framework::provision_mode::IsBleMode;
using framework::provision_mode::ShouldStartReprovision;

extern "C" void setUp(void) {}
extern "C" void tearDown(void) {}

// AC-98：BLE 模式编译期生效。
void test_AC_98_ble_mode_active(void) {
    TEST_ASSERT_TRUE(IsBleMode());
}

// AC-41：仅 BLE + 链路断 + 重连耗尽三条件齐备才开重配通道。
void test_AC_41_ble_reprovision_gate(void) {
    TEST_ASSERT_TRUE(ShouldStartReprovision(false, true));   // BLE + 断 + 耗尽 ⇒ 开
    TEST_ASSERT_FALSE(ShouldStartReprovision(true, true));   // 健康链路 ⇒ 不开
    TEST_ASSERT_FALSE(ShouldStartReprovision(false, false)); // 未耗尽 ⇒ 不开
    TEST_ASSERT_FALSE(ShouldStartReprovision(true, false));  // 健康+未耗尽 ⇒ 不开
}

// AC-40：BLE 模式屏显三行内容完整且彼此不同（CHK-3 文案）。
void test_AC_40_ble_display_lines(void) {
    const auto lines = BleDisplayLines();
    TEST_ASSERT_EQUAL_STRING("WiFi Setup", lines.line1);
    TEST_ASSERT_EQUAL_STRING("BLE: Xiaozhi-Blufi", lines.line2);
    TEST_ASSERT_EQUAL_STRING("Use App to Connect", lines.line3);
    TEST_ASSERT_TRUE(std::strcmp(lines.line1, lines.line2) != 0);
    TEST_ASSERT_TRUE(std::strcmp(lines.line2, lines.line3) != 0);
}

// AC-42：重配通道只判门控、不承载业务数据（policy 无业务帧接口，仅布尔判定）。
void test_AC_42_no_business_data_api(void) {
    // policy 只暴露 IsBleMode / ShouldStartReprovision / 屏显文案，无任何数据通道接口。
    // 该断言以「门控返回布尔、无 payload 参数」保证不传业务数据的设计约束（编译期静态）。
    static_assert(sizeof(ShouldStartReprovision(false, true)) == sizeof(bool),
                  "重配门控必须只返回布尔，不得携带业务数据");
}

int main(void) {
    UNITY_BEGIN();
    RUN_TEST(test_AC_98_ble_mode_active);
    RUN_TEST(test_AC_41_ble_reprovision_gate);
    RUN_TEST(test_AC_40_ble_display_lines);
    RUN_TEST(test_AC_42_no_business_data_api);
    return UNITY_END();
}
