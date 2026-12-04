#include "storage.h"

#include <cstdio>
#include <cstdlib>
#include <mutex>

#include "esp_littlefs.h"
#include "nvs_flash.h"

namespace framework {
namespace storage {

namespace {
constexpr char kStoragePartitionLabel[] = "assets";
constexpr char kStorageBasePath[] = "/assets";
}  // namespace

bool Storage::inited_ = false;
NvsBackend Storage::nvs_instance_;
FileBackend Storage::file_instance_;

esp_err_t Storage::Init() {
    // 并发首初始化互斥：双任务同时见 inited_==false 会双跑 esp_vfs_littlefs_register
    // （双挂载点 / 双 lfs 实例，同一 flash 分区被两个实例操作即踩坏）。幂等语义不变。
    static std::mutex init_mutex;
    std::lock_guard<std::mutex> lock(init_mutex);
    if (inited_) {
        return ESP_OK;  // 幂等
    }

    // ① 初始化 NVS（默认 nvs 分区）—— 硬依赖：无 nvs 盘直接中断启动（REQ 变更）。
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        nvs_flash_erase();
        err = nvs_flash_init();
    }
    if (err != ESP_OK) {
        std::printf("storage: nvs_flash_init fatal: %s — aborting\n", esp_err_to_name(err));
        abort();
    }
    // 在固定 namespace "nvs" 上打开（NvsBackend::Init）。
    err = nvs_instance_.Init();
    if (err != ESP_OK) {
        std::printf("storage: nvs open fatal: %s — aborting\n", esp_err_to_name(err));
        abort();
    }

    // ② 挂载文件分区（littlefs，joltwallet/littlefs）到 /assets（REQ-38②，降级不阻断）。
    esp_vfs_littlefs_conf_t conf = {};
    conf.base_path = kStorageBasePath;
    conf.partition_label = kStoragePartitionLabel;
    conf.format_if_mount_failed = true;
    err = esp_vfs_littlefs_register(&conf);
    if (err != ESP_OK) {
        // 降级：只记日志、不阻断设备启动（REQ-38②④）。
        std::printf("storage: littlefs mount failed (%s): %s\n",
                    esp_err_to_name(err), kStoragePartitionLabel);
        return err;
    }

    inited_ = true;
    return ESP_OK;
}

esp_err_t Storage::Format() {
    // 恢复出厂：直接格式化分区。esp_littlefs_format 内部自处理两种情况：
    //   已注册挂载 → 卸载 → 格式化 → 自动重挂载；未注册（启动降级）→ 临时上下文格式化。
    // 注意：不可先 esp_vfs_littlefs_unregister——该 API 按「分区标签」查找，传挂载路径
    // （如 "/assets"）必报 "Partition was never registered."/ESP_ERR_INVALID_STATE；
    // 且卸载-注册往返并无必要。格式化失败时保持现状（已挂载则组件已自动重挂），门面仍可用。
    return esp_littlefs_format(kStoragePartitionLabel);
}

NvsBackend& Storage::nvs() { return nvs_instance_; }
FileBackend& Storage::file() { return file_instance_; }

}  // namespace storage
}  // namespace framework
