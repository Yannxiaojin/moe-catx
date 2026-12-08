# -*- coding: utf-8 -*-
"""devmode 配置能力单测：AC-10 / AC-11 加密与掩码（先写后实现）。

运行：
    cd xiaozhi-esp32-server
    DEVICE_LLM_ENCRYPTION_KEY=<base64(32 bytes)> pytest tests/test_devmode_config.py -v
"""
import base64
import os
import sys

import pytest

SERVER_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SERVER_ROOT not in sys.path:
    sys.path.insert(0, SERVER_ROOT)

from core.utils.devmode_crypto import decrypt_key, encrypt_key, mask_key  # noqa: E402


@pytest.fixture(autouse=True)
def _encryption_key(monkeypatch):
    """测试专用密钥（32 字节 base64），经环境变量注入，不硬编码进生产代码。"""
    monkeypatch.setenv(
        "DEVICE_LLM_ENCRYPTION_KEY",
        base64.b64encode(b"0123456789abcdef0123456789abcdef").decode("ascii"),
    )


def test_AC_10_encrypted_key_never_plaintext_and_roundtrip():
    """AC-10：密文不含明文、随机 nonce 使两次密文不同、解密往返还原。"""
    plaintext = "sk-1234567890abcdefXYZ"
    cipher_a = encrypt_key(plaintext)
    cipher_b = encrypt_key(plaintext)

    assert plaintext not in cipher_a
    assert cipher_a != cipher_b, "AES-GCM 随机 nonce 应使同明文两次密文不同"
    assert decrypt_key(cipher_a) == plaintext
    assert decrypt_key(cipher_b) == plaintext


def test_AC_10_missing_master_key_fails_explicitly(monkeypatch):
    """AC-10：主密钥缺失时明确报错，不静默降级为明文存储。"""
    monkeypatch.delenv("DEVICE_LLM_ENCRYPTION_KEY", raising=False)
    with pytest.raises(RuntimeError, match="DEVICE_LLM_ENCRYPTION_KEY"):
        encrypt_key("sk-anything")


def test_AC_11_mask_reveals_only_last_four_digits():
    """AC-11：掩码只显示末四位，其余以固定字符遮盖，不可用于调用。"""
    assert mask_key("sk-1234567890abcd") == "****abcd"
    masked = mask_key("sk-short")
    assert masked == "****hort"
    assert "sk-" not in mask_key("sk-1234567890abcd")
