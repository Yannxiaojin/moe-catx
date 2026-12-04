#ifndef FRAMEWORK_PROVISION_PROVISION_MODE_POLICY_H_
#define FRAMEWORK_PROVISION_PROVISION_MODE_POLICY_H_

// 配网模式策略（20261204_provision-mode-switch）：编译期二选一与断网重配门控的
// 纯逻辑部分，零 ESP / FreeRTOS 依赖，便于 host 单测直接覆盖（AGENTS.md:175）。
//
// 编译期由构建配置注入 XZ_PROVISION_MODE_IS_BLE（1=BLE，0/未定义=AP 回落）；
// 运行期只读取、不改写，非法或未配置一律回落 AP。

#if defined(XZ_PROVISION_MODE_IS_BLE) && XZ_PROVISION_MODE_IS_BLE == 1
#define XZ_PROVISION_MODE_BLE_ACTIVE 1
#else
#define XZ_PROVISION_MODE_BLE_ACTIVE 0
#endif

namespace framework {
namespace provision_mode {

// 编译期生效模式（true=BLE，false=AP）。
constexpr bool IsBleMode() { return XZ_PROVISION_MODE_BLE_ACTIVE == 1; }

// 断网重配通道门控：仅在 BLE 模式 + 重连耗尽 + 非健康链路三条件齐备时开启（CHK-1/CHK-2）。
constexpr bool ShouldStartReprovision(bool link_up, bool retry_exhausted) {
    return IsBleMode() && retry_exhausted && !link_up;
}

// BLE 模式屏显三行（CHK-3）；AP 模式沿用配置页热点三行，由展示层现取 SSID/URL。
struct DisplayLines {
    const char* line1;
    const char* line2;
    const char* line3;
};

constexpr DisplayLines BleDisplayLines() {
    return {"WiFi Setup", "BLE: Xiaozhi-Blufi", "Use App to Connect"};
}

}  // namespace provision_mode
}  // namespace framework

#endif  // FRAMEWORK_PROVISION_PROVISION_MODE_POLICY_H_
