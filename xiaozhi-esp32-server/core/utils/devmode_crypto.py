# -*- coding: utf-8 -*-
"""设备自定义大模型密钥加密工具（devmode · DEC-1 / DEC-3）。

AES-GCM 认证加密：随机 nonce 与密文同存、base64 编码后落库；
主密钥来自环境变量 DEVICE_LLM_ENCRYPTION_KEY（32 字节 base64），缺失即明确失败，
不降级为明文存储。明文与密钥均不写日志。
"""
import base64
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

_ENV_KEY = "DEVICE_LLM_ENCRYPTION_KEY"
_MASK_PREFIX = "****"


def _master_key() -> bytes:
    """读取并校验主密钥；缺失或格式非法时明确报错。"""
    raw = os.environ.get(_ENV_KEY)
    if not raw:
        raise RuntimeError(
            f"缺少 {_ENV_KEY}：设备自定义大模型密钥加密不可用（不降级为明文）"
        )
    try:
        key = base64.b64decode(raw, validate=True)
    except Exception as exc:
        raise RuntimeError(f"{_ENV_KEY} 不是合法的 base64 编码") from exc
    if len(key) != 32:
        raise RuntimeError(f"{_ENV_KEY} 必须解码为 32 字节 AES 密钥")
    return key


def encrypt_key(plaintext: str) -> str:
    """加密密钥明文，返回 base64(nonce + ciphertext)。"""
    plain = plaintext or ""
    nonce = os.urandom(12)
    cipher = AESGCM(_master_key()).encrypt(nonce, plain.encode("utf-8"), None)
    return base64.b64encode(nonce + cipher).decode("ascii")


def decrypt_key(ciphertext: str) -> str:
    """解密密文；认证失败抛明确异常，绝不静默返回不可用值。"""
    raw = base64.b64decode(ciphertext, validate=True)
    if len(raw) < 13:
        raise ValueError("密钥密文格式非法")
    nonce, cipher = raw[:12], raw[12:]
    return AESGCM(_master_key()).decrypt(nonce, cipher, None).decode("utf-8")


def mask_key(key: str) -> str:
    """生成掩码：固定四星 + 末四位；仅用于识别，不可用于调用模型。"""
    if not key:
        return ""
    tail = key[-4:] if len(key) >= 4 else key
    return _MASK_PREFIX + tail
