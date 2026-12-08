# -*- coding: utf-8 -*-
"""devmode · AC-12 / AC-13：会话按设备读取自定义模型配置与安全回退（先写后实现）。"""
import base64
import os
import sys
import tempfile

import pytest
from sqlalchemy.orm import sessionmaker

SERVER_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SERVER_ROOT not in sys.path:
    sys.path.insert(0, SERVER_ROOT)

from core.user.database import Database  # noqa: E402
from core.user.models import DeviceLlmConfig  # noqa: E402
from core.utils.devmode_crypto import encrypt_key  # noqa: E402
from core.utils.devmode_llm import load_devmode_llm_config  # noqa: E402  尚未存在 → 红灯


@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv(
        "DEVICE_LLM_ENCRYPTION_KEY",
        base64.b64encode(b"0123456789abcdef0123456789abcdef").decode("ascii"),
    )
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    os.remove(path)
    db = Database()
    db.init(url=f"sqlite:///{path}")
    Session = sessionmaker(bind=db.engine)
    with Session() as s:
        s.add(DeviceLlmConfig(
            user_id=7, device_id="dev-A", enabled=1,
            base_url="https://a.example/v1", model="model-a",
            encrypted_key=encrypt_key("sk-secret-a"), key_mask="****ret-a",
        ))
        s.add(DeviceLlmConfig(
            user_id=7, device_id="dev-B", enabled=0,
            base_url="", model="", encrypted_key="", key_mask="",
        ))
        s.add(DeviceLlmConfig(
            user_id=7, device_id="dev-C", enabled=1,
            base_url="https://c.example/v1", model="model-c",
            encrypted_key="not-a-valid-cipher", key_mask="****xxxx",
        ))
        s.add(DeviceLlmConfig(
            user_id=9, device_id="dev-D", enabled=1,
            base_url="https://d.example/v1", model="model-d",
            encrypted_key=encrypt_key("sk-secret-d"), key_mask="****ret-d",
        ))
        s.commit()
    monkeypatch.setattr("core.utils.devmode_llm.get_session", Session)
    try:
        yield Session
    finally:
        if os.path.exists(path):
            os.remove(path)


def test_AC_12_enabled_config_yields_compatible_provider_config(env):
    """AC-12：启用态产出兼容 provider 配置（地址/模型/解密密钥），供会话覆盖使用。"""
    cfg = load_devmode_llm_config("dev-A")
    assert cfg is not None
    assert cfg["type"] == "openai"
    assert cfg["base_url"] == "https://a.example/v1"
    assert cfg["model_name"] == "model-a"
    assert cfg["api_key"] == "sk-secret-a"


def test_AC_12_disabled_config_returns_none_for_default_model(env):
    """AC-12：关闭态返回 None，会话使用服务端默认模型。"""
    assert load_devmode_llm_config("dev-B") is None
    assert load_devmode_llm_config("dev-missing") is None


def test_AC_13_broken_cipher_falls_back_without_raising(env):
    """AC-13：密钥解密失败安全回退默认模型，不抛未处理异常。"""
    assert load_devmode_llm_config("dev-C") is None


def test_AC_12_other_device_config_is_isolated(env):
    """AC-12：各设备配置独立，不串味。"""
    cfg = load_devmode_llm_config("dev-D")
    assert cfg is not None and cfg["model_name"] == "model-d"
    assert cfg["base_url"] == "https://d.example/v1"
