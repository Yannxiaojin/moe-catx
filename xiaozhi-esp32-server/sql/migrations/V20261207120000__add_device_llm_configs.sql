-- 开发者模式 · 自定义大模型配置表（devmode · V20261207120000）
-- 每设备一份配置；密钥只存 AES-GCM 密文与掩码，明文永不落库（AC-10/AC-11）。
-- 字段 created_at/updated_at 为 UTC ISO-8601 文本，与 models.py / schema.sql 同口径。
CREATE TABLE IF NOT EXISTS t_device_llm_configs (
    id            INTEGER      PRIMARY KEY AUTOINCREMENT,
    user_id       INTEGER      NOT NULL,
    device_id     VARCHAR(64)  NOT NULL,
    enabled       INTEGER      NOT NULL DEFAULT 1,
    base_url      VARCHAR(512) NOT NULL DEFAULT '',
    model         VARCHAR(128) NOT NULL DEFAULT '',
    encrypted_key TEXT         NOT NULL DEFAULT '',
    key_mask      VARCHAR(64)  NOT NULL DEFAULT '',
    created_at    TEXT         NOT NULL DEFAULT (datetime('now')),
    updated_at    TEXT         NOT NULL DEFAULT (datetime('now')),
    UNIQUE (user_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_dev_llm_user_device
    ON t_device_llm_configs (user_id, device_id);
