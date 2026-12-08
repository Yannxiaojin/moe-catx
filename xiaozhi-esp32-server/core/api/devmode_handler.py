# -*- coding: utf-8 -*-
"""开发者模式 HTTP 接口（devmode · 20261102_moecat-devmode）。

三端点：读取配置 / 保存配置 / 测试连接。密钥只加密落库、只回掩码；
地址安全校验先于任何出站请求；测试端点零写库。
"""
import asyncio
import inspect
import ipaddress
import time
from urllib.parse import urlparse

import aiohttp
from aiohttp import web

from core.api.base_handler import BaseHandler
from core.user.database import get_session
from core.user.models import Device, DeviceLlmConfig
from core.utils.devmode_crypto import encrypt_key, mask_key

TAG = __name__
TIMEOUT_SECONDS = 10
MAX_URL = 512
MAX_MODEL = 128


def is_safe_llm_url(url: str) -> bool:
    """地址白名单：公网 HTTPS 或 loopback HTTP；内网与其它协议一律拒绝。"""
    try:
        parsed = urlparse((url or "").strip())
    except Exception:
        return False
    scheme = parsed.scheme.lower()
    host = parsed.hostname
    if not host:
        return False
    try:
        addr = ipaddress.ip_address(host)
    except ValueError:
        addr = None
    if scheme == "https":
        return addr is None or addr.is_global
    if scheme == "http":
        return addr.is_loopback if addr else host.lower() == "localhost"
    return False


async def post_chat_completions(base_url: str, model: str, key: str):
    """代发一次最小兼容对话请求，返回 (是否连通, 耗时毫秒, 失败码)。"""
    url = base_url.rstrip("/") + "/chat/completions"
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": "ping"}],
        "max_tokens": 1,
    }
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    start = time.monotonic()

    def _ms():
        return max(0, int((time.monotonic() - start) * 1000))

    try:
        timeout = aiohttp.ClientTimeout(total=TIMEOUT_SECONDS)
        async with aiohttp.ClientSession(timeout=timeout) as sess:
            async with sess.post(url, json=payload, headers=headers) as resp:
                elapsed = _ms()
                if resp.status in (401, 403):
                    return False, elapsed, "AUTH_FAILED"
                if resp.status in (400, 404):
                    return False, elapsed, "MODEL_NOT_FOUND"
                if resp.status >= 500:
                    return False, elapsed, "UNREACHABLE"
                data = await resp.json(content_type=None)
                if isinstance(data, dict) and data.get("error"):
                    return False, elapsed, "MODEL_NOT_FOUND"
                return True, elapsed, ""
    except asyncio.TimeoutError:
        return False, _ms(), "TIMEOUT"
    except Exception:
        # 不记录密钥与 URL 中的敏感片段，只返回分类失败码
        return False, _ms(), "UNREACHABLE"


class DevModeHandler(BaseHandler):
    """按设备的自定义大模型配置接口。"""

    def __init__(self, config: dict):
        super().__init__(config)

    def _current_user_id(self, request):
        """鉴权中间件注入的用户标识；缺失即未登录。"""
        try:
            user_id = request.get("user_id")
        except Exception:
            user_id = None
        return int(user_id) if user_id else None

    def _is_device_owner(self, user_id: int, device_id: str) -> bool:
        """归属校验：仅当前用户绑定该设备时为真。"""
        with get_session() as session:
            return (
                session.query(Device)
                .filter(Device.user_id == user_id, Device.device_id == device_id)
                .first()
                is not None
            )

    def _fail(self, code: str, message: str, status: int = 400):
        return self._json({"ok": False, "code": code, "message": message}, status=status)

    async def handle_get_config(self, request):
        """GET /xiaozhi/device/llm-config：回显配置，密钥只回掩码。"""
        user_id = self._current_user_id(request)
        if not user_id:
            return self._fail("UNAUTHORIZED", "未登录或登录态已失效", 401)
        device_id = (request.query.get("device_id") or "").strip()
        if not device_id:
            return self._fail("INVALID_FIELD", "缺少 device_id")
        if not self._is_device_owner(user_id, device_id):
            return self._fail("NO_DEVICE", "设备不存在或不属于当前用户", 404)
        with get_session() as session:
            row = (
                session.query(DeviceLlmConfig)
                .filter_by(user_id=user_id, device_id=device_id)
                .first()
            )
            data = row.to_echo() if row else {
                "enabled": False, "base_url": "", "model": "", "key_mask": ""
            }
        return self._json({"ok": True, "data": data})

    async def handle_save_config(self, request):
        """POST /xiaozhi/device/llm-config：保存或关闭配置；密钥加密落库。"""
        user_id = self._current_user_id(request)
        if not user_id:
            return self._fail("UNAUTHORIZED", "未登录或登录态已失效", 401)
        try:
            body = await request.json()
        except Exception:
            return self._fail("INVALID_FIELD", "请求体需为 JSON")
        device_id = (body.get("device_id") or "").strip()
        enabled = body.get("enabled") is True
        base_url = (body.get("base_url") or "").strip()
        model = (body.get("model") or "").strip()
        key = (body.get("key") or "").strip()
        if not device_id or not self._is_device_owner(user_id, device_id):
            return self._fail("NO_DEVICE", "设备不存在或不属于当前用户", 404)
        if len(base_url) > MAX_URL or len(model) > MAX_MODEL:
            return self._fail("INVALID_FIELD", "接口地址或模型名称超长")

        with get_session() as session:
            row = (
                session.query(DeviceLlmConfig)
                .filter_by(user_id=user_id, device_id=device_id)
                .first()
            )
            if enabled and (not base_url or not model):
                return self._fail("INVALID_FIELD", "请填写接口地址、Key 和模型名称")
            if enabled and not key and row is None:
                return self._fail("INVALID_FIELD", "首次配置必须填写 API Key")
            # 关闭态清空表单字段；密钥为空表示沿用旧密文（CHK-2）
            if not enabled:
                base_url, model, key = "", "", ""
            encrypted = encrypt_key(key) if key else (row.encrypted_key if row else "")
            mask = mask_key(key) if key else (row.key_mask if row else "")
            if row is None:
                row = DeviceLlmConfig(user_id=user_id, device_id=device_id)
                session.add(row)
            row.enabled = int(enabled)
            row.base_url = base_url
            row.model = model
            row.encrypted_key = encrypted
            row.key_mask = mask
            session.commit()
            data = row.to_echo()
        return self._json({"ok": True, "data": data})

    async def handle_test_connection(self, request):
        """POST /xiaozhi/device/llm-config/test：代发一次请求，零写库。"""
        user_id = self._current_user_id(request)
        if not user_id:
            return self._fail("UNAUTHORIZED", "未登录或登录态已失效", 401)
        try:
            body = await request.json()
        except Exception:
            return self._fail("INVALID_FIELD", "请求体需为 JSON")
        device_id = (body.get("device_id") or "").strip()
        if not device_id or not self._is_device_owner(user_id, device_id):
            return self._fail("NO_DEVICE", "设备不存在或不属于当前用户", 404)
        base_url = (body.get("base_url") or "").strip()
        model = (body.get("model") or "").strip()
        key = (body.get("key") or "").strip()
        if not base_url or not model or not key:
            return self._fail("INVALID_FIELD", "请填写接口地址、Key 和模型名称")
        if not is_safe_llm_url(base_url):
            return self._fail("INVALID_ADDRESS", "接口地址不被允许")
        result = post_chat_completions(base_url, model, key)
        if inspect.isawaitable(result):
            result = await result
        ok, elapsed_ms, code = result
        if ok:
            return self._json({"ok": True, "data": {"reachable": True, "elapsed_ms": elapsed_ms}})
        return self._json({
            "ok": False, "code": code, "message": "连接失败",
            "data": {"reachable": False, "reason": code},
        })
