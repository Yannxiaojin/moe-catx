# -*- coding: utf-8 -*-
"""按设备读取自定义大模型配置，产出可注入会话的 provider 配置（devmode）。

会话上下文只持有 device_id（全局唯一），故按设备读取；关闭、未配置、
解密失败或字段缺失一律返回 None，由调用方回退服务端默认模型（INV-4）。
"""
from config.logger import setup_logging
from core.user.database import get_session
from core.user.models import DeviceLlmConfig
from core.utils.devmode_crypto import decrypt_key

TAG = __name__
_LOGGER = setup_logging()
PROVIDER_NAME = "__devmode__"


def load_devmode_llm_config(device_id: str) -> dict | None:
    """启用态返回兼容 provider 配置；任何不可用情形返回 None（安全回退默认模型）。"""
    device_id = (device_id or "").strip()
    if not device_id:
        return None
    try:
        with get_session() as session:
            row = (
                session.query(DeviceLlmConfig)
                .filter_by(device_id=device_id)
                .first()
            )
            if row is None:
                return None
            enabled, base_url, model, encrypted = (
                row.enabled, row.base_url, row.model, row.encrypted_key
            )
        if not enabled or not base_url or not model or not encrypted:
            return None
        api_key = decrypt_key(encrypted)
    except Exception as exc:
        # 不记密钥与地址，只记异常类型
        _LOGGER.bind(tag=TAG).warning(
            f"设备自定义大模型配置不可用，回退默认模型: {type(exc).__name__}"
        )
        return None
    return {
        "type": "openai",
        "base_url": base_url,
        "model_name": model,
        "api_key": api_key,
        "temperature": 0.7,
        "max_tokens": 500,
        "top_p": 1,
    }
