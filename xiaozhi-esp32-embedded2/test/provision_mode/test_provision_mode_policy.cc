// AC-98 / AC-39 / AC-43 派生单测：AP 模式（默认回落）判据（20261204_provision-mode-switch）。
// 未定义 XZ_PROVISION_MODE_IS_BLE ⇒ 回落 AP，验证「非法/未配置回落默认」不阻断。
#include <string>

#include "unity.h"
#include "provision_mode_policy.h"

using framework::provision_mode::IsBleMode;
using framework::provision_mode::ShouldStartReprovision;

extern "C" void setUp(void) {}
extern "C" void tearDown(void) {}

// AC-98：未配置/非法取值回落 AP（默认模式）。
void test_AC_98_unconfigured_falls_back_to_ap(void) {
    TEST_ASSERT_FALSE(IsBleMode());
}

// AC-39：AP 模式下断网重配门控恒假（AP 模式维持既有重连策略零变化）。
void test_AC_39_ap_mode_never_starts_reprovision(void) {
    TEST_ASSERT_FALSE(ShouldStartReprovision(false, true));   // 链路断+耗尽：AP 仍不开
    TEST_ASSERT_FALSE(ShouldStartReprovision(true, true));    // 健康链路：恒不开
    TEST_ASSERT_FALSE(ShouldStartReprovision(false, false));  // 未耗尽：恒不开
}

// AC-43：三条件门控——AP 模式下任何组合都不开（幂等/互斥的判据层）。
void test_AC_43_ap_mode_gate_is_strict(void) {
    for (int up = 0; up < 2; ++up) {
        for (int exhausted = 0; exhausted < 2; ++exhausted) {
            TEST_ASSERT_FALSE(ShouldStartReprovision(up != 0, exhausted != 0));
        }
    }
}

int main(void) {
    UNITY_BEGIN();
    RUN_TEST(test_AC_98_unconfigured_falls_back_to_ap);
    RUN_TEST(test_AC_39_ap_mode_never_starts_reprovision);
    RUN_TEST(test_AC_43_ap_mode_gate_is_strict);
    return UNITY_END();
}
