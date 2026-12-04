// test/xiaozhi — 应用层保活 ping 契约（main/xiaozhi/include/keepalive_ping.h）。
//
// 断连根因：设备只发 WebSocket 控制帧 Ping，服务端 connection.py 仅把应用层
// {"type":"ping"} 计入 last_keepalive_time，600s 空闲后被 _check_timeout 主动关闭。
// 本用例锁死固件上行 ping 的周期/类型/载荷口径，防止再次退化。

#include "unity.h"
#include "keepalive_ping.h"

#include <string>

void setUp(void) {}
void tearDown(void) {}

// 周期与服务端配置注释（data/.config.yaml：固件每 30s 发一次 ping）对齐
static void test_bugfix_keepalive_ping_interval_is_30s(void) {
    TEST_ASSERT_EQUAL_INT(30000, app::kKeepalivePingIntervalMs);
}

// 周期相对服务端 link_idle_timeout_seconds 默认 600s 有 ≥10 倍余量
static void test_bugfix_keepalive_ping_interval_has_margin(void) {
    TEST_ASSERT_TRUE(app::kServerLinkIdleTimeoutMs >= app::kKeepalivePingIntervalMs * 10);
}

// type 必须与服务端 TextMessageType.PING / PingMessageHandler 完全匹配
static void test_bugfix_keepalive_ping_type_matches_server(void) {
    TEST_ASSERT_EQUAL_STRING("ping", app::KeepalivePingType());
}

// payload 为合法 JSON 对象且含 transport 字段（与 SendPong 对称）
static void test_bugfix_keepalive_ping_payload_shape(void) {
    const std::string payload = app::KeepalivePingPayload();
    TEST_ASSERT_EQUAL_STRING("{\"transport\":\"websocket\"}", payload.c_str());
    TEST_ASSERT_TRUE(payload.find("\"transport\"") != std::string::npos);
}

// 载荷构造为纯函数：多次调用结果稳定
static void test_bugfix_keepalive_ping_payload_is_stable(void) {
    const std::string first = app::KeepalivePingPayload();
    const std::string second = app::KeepalivePingPayload();
    TEST_ASSERT_EQUAL_STRING(first.c_str(), second.c_str());
}

int main(void) {
    UNITY_BEGIN();
    RUN_TEST(test_bugfix_keepalive_ping_interval_is_30s);
    RUN_TEST(test_bugfix_keepalive_ping_interval_has_margin);
    RUN_TEST(test_bugfix_keepalive_ping_type_matches_server);
    RUN_TEST(test_bugfix_keepalive_ping_payload_shape);
    RUN_TEST(test_bugfix_keepalive_ping_payload_is_stable);
    return UNITY_END();
}
