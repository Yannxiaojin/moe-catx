#ifndef APP_XIAOZHI_KEEPALIVE_PING_H_
#define APP_XIAOZHI_KEEPALIVE_PING_H_

#include <string>

namespace app {

// 应用层保活 ping 上报周期（毫秒）：与服务端 data/.config.yaml 注释
// "固件常驻长连接每 30s 发一次 ping，服务端回 pong 保活" 对齐。
// 服务端 link_idle_timeout_seconds 默认 600s，30s 上报提供 20 倍余量。
constexpr int kKeepalivePingIntervalMs = 30000;

// 服务端空闲超时兜底（毫秒）：仅用于测试断言余量，非运行时依赖。
constexpr int kServerLinkIdleTimeoutMs = 600000;

// 上行 ping 的 type：与服务端 TextMessageType.PING（"ping"）一致。
inline const char* KeepalivePingType() { return "ping"; }

// 上行 ping 的 payload：与 SendPong 对称，服务端拍平后忽略具体字段。
inline std::string KeepalivePingPayload() { return "{\"transport\":\"websocket\"}"; }

}  // namespace app

#endif  // APP_XIAOZHI_KEEPALIVE_PING_H_
