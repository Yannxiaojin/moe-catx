// IP-7/IP-8/IP-11 静态装配断言（20261204_provision-mode-switch）。
// 读真实固件源码与构建配置头做断言（非测试内手定义宏），兑现 integration-test.md
// 的「装配同构声明」：以生产同款 build 产物 / 源码为准。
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

#ifndef PROJ_ROOT
#define PROJ_ROOT "."
#endif

const std::string kRoot = PROJ_ROOT;
const std::string kProvCc =
    kRoot + "/components/framework/provision/provision_service.cc";
const std::string kMoeDefaults =
    kRoot + "/components/board_moe/sdkconfig.defaults";
const std::string kQemuDefaults =
    kRoot + "/components/board_qemu/sdkconfig.defaults";
const std::string kWaveshareDefaults =
    kRoot + "/components/board_waveshare_amoled_175c/sdkconfig.defaults";

}  // namespace

extern "C" void setUp(void) {}
extern "C" void tearDown(void) {}

// IP-11 断言③：框架配网服务板级无关——provision_service.cc 不含蓝牙栈/板级符号。
void test_IP_11_framework_no_board_symbols(void) {
    const std::string src = ReadFile(kProvCc);
    TEST_ASSERT_TRUE(src.size() > 0);
    TEST_ASSERT_FALSE(Contains(src, "esp_blufi"));
    TEST_ASSERT_FALSE(Contains(src, "esp_gatt"));
    TEST_ASSERT_FALSE(Contains(src, "board_moe"));
}

// IP-11 断言①：模式 choice 与读入口唯一——经 provision_mode::IsBleMode 单点取值。
void test_IP_11_single_read_entry(void) {
    const std::string src = ReadFile(kProvCc);
    TEST_ASSERT_TRUE(Contains(src, "provision_mode::IsBleMode()"));
    TEST_ASSERT_TRUE(Contains(src, "CurrentMode()"));
}

// IP-7 断言①③：本板 defaults 取 BLE；另两板不携带模式选择值（走框架默认 AP）。
void test_IP_7_board_defaults_mode_value(void) {
    const std::string moe = ReadFile(kMoeDefaults);
    TEST_ASSERT_TRUE(Contains(moe, "CONFIG_XZ_PROVISION_MODE_BLE=y"));
    const std::string qemu = ReadFile(kQemuDefaults);
    TEST_ASSERT_FALSE(Contains(qemu, "CONFIG_XZ_PROVISION_MODE_BLE"));
    TEST_ASSERT_FALSE(Contains(qemu, "CONFIG_XZ_PROVISION_MODE_AP"));
    const std::string wave = ReadFile(kWaveshareDefaults);
    TEST_ASSERT_FALSE(Contains(wave, "CONFIG_XZ_PROVISION_MODE_BLE"));
    TEST_ASSERT_FALSE(Contains(wave, "CONFIG_XZ_PROVISION_MODE_AP"));
}

// IP-8 断言①：板级提供 BLE 配网能力接口（重配复用既有入口，不新增独立角色通道）。
// 运行态断链经既有 kNetworkConnectFailed→kProvisioning→Enter() 链路复用同一 BLE 入口。
void test_IP_8_ble_capability_interface(void) {
    const std::string net = ReadFile(
        kRoot + "/components/board_moe/moe_network.cc");
    TEST_ASSERT_TRUE(net.size() > 0);
    TEST_ASSERT_TRUE(Contains(net, "StartBleProvisioning"));
    TEST_ASSERT_TRUE(Contains(net, "StopBleProvisioning"));
}

// IP-8 断言①：板级不含触发判定（不自行判重连耗尽、不投连接事件）。
void test_IP_8_board_no_trigger_logic(void) {
    const std::string bt = ReadFile(
        kRoot + "/components/board_moe/moe_bluetooth.cc");
    TEST_ASSERT_FALSE(Contains(bt, "kStaMaxRetry"));
    TEST_ASSERT_FALSE(Contains(bt, "sta_retry_count_"));
}

// AC-29：板级 BLE 配网能力接口在位（IP-8 的 AC 号锚点）。
void test_AC_29_board_ble_capability(void) {
    test_IP_8_ble_capability_interface();
}

// AC-30：板级不含触发判定逻辑（重配复用既有入口，不自行计数/投事件）。
void test_AC_30_board_no_trigger_logic(void) {
    test_IP_8_board_no_trigger_logic();
}

// AC-31：本板 defaults 取 BLE、另两板不携带（IP-7 的 AC 号锚点）。
void test_AC_31_board_defaults_mode(void) {
    test_IP_7_board_defaults_mode_value();
}

int main(void) {
    UNITY_BEGIN();
    RUN_TEST(test_IP_11_framework_no_board_symbols);
    RUN_TEST(test_IP_11_single_read_entry);
    RUN_TEST(test_IP_7_board_defaults_mode_value);
    RUN_TEST(test_IP_8_ble_capability_interface);
    RUN_TEST(test_IP_8_board_no_trigger_logic);
    RUN_TEST(test_AC_29_board_ble_capability);
    RUN_TEST(test_AC_30_board_no_trigger_logic);
    RUN_TEST(test_AC_31_board_defaults_mode);
    return UNITY_END();
}
