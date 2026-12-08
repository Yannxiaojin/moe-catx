# -*- coding: utf-8 -*-
"""devmode 三端点单测：AC-9 / AC-14 / AC-15 / AC-16 / AC-17 / AC-18（先写后实现）。

仅验证 handler 层契约与错误分类；真实 HTTP 出站与归属链路见 IT-1/IT-3。
"""
import json
import os
import sys
import tempfile

import pytest
from sqlalchemy.orm import sessionmaker

SERVER_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SERVER_ROOT not in sys.path:
    sys.path.insert(0, SERVER_ROOT)

from core.api.devmode_handler import (  # noqa: E402  尚未存在 → 红灯
    DevModeHandler,
    is_safe_llm_url,
)
from core.user.database import Database  # noqa: E402
from core.user.models import DeviceLlmConfig  # noqa: E402


class FakeRequest:
    def __init__(self, body=None, user_id=7, query=None):
        self._body = body or {}
        self.user_id = user_id
        self.query = query or {}
        self.headers = {"Authorization": "Bearer fake"}

    async def json(self):
        return self._body


def _body(resp):
    return json.loads(resp.text)


@pytest.fixture
def env(monkeypatch):
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    os.remove(path)
    db = Database()
    db.init(url=f"sqlite:///{path}")
    Session = sessionmaker(bind=db.engine)
    monkeypatch.setattr("core.api.devmode_handler.get_session", Session)
    handler = DevModeHandler({"secret_key": "unit-test"})
    monkeypatch.setattr(handler, "_current_user_id", lambda req: req.user_id)
    monkeypatch.setattr(
        handler, "_is_device_owner", lambda uid, did: uid == 7 and did == "dev-A"
    )
    try:
        yield handler, Session
    finally:
        if os.path.exists(path):
            os.remove(path)


@pytest.mark.asyncio
async def test_AC_9_non_owner_read_rejected_without_write(env):
    """AC-9：非属主读配置返回失败语义，库中零写入。"""
    handler, Session = env
    resp = await handler.handle_get_config(FakeRequest(user_id=9, query={"device_id": "dev-A"}))
    body = _body(resp)
    assert body["ok"] is False and body["code"] in ("FORBIDDEN", "NO_DEVICE")
    with Session() as s:
        assert s.query(DeviceLlmConfig).count() == 0


@pytest.mark.asyncio
async def test_AC_14_invalid_fields_rejected_without_write(env):
    """AC-14：启用态三字段为空/超长均返回 INVALID_FIELD 且不写库。"""
    handler, Session = env
    bad_bodies = [
        {"device_id": "dev-A", "enabled": True, "base_url": "", "model": "m", "key": "sk-x"},
        {"device_id": "dev-A", "enabled": True, "base_url": "https://a/v1", "model": "m", "key": ""},
        {"device_id": "dev-A", "enabled": True, "base_url": "https://a/v1", "model": "x" * 129, "key": "sk-x"},
    ]
    for body in bad_bodies:
        resp = await handler.handle_save_config(FakeRequest(body=body))
        assert _body(resp)["ok"] is False
        assert _body(resp).get("code") == "INVALID_FIELD"
        assert _body(resp).get("message") != "请求体需为 JSON", "不得因请求体解析失败假绿"
    with Session() as s:
        assert s.query(DeviceLlmConfig).count() == 0


@pytest.mark.asyncio
async def test_AC_15_test_connection_success_returns_elapsed_ms(env, monkeypatch):
    """AC-15：测试连接成功返回 reachable 与非负整数耗时。"""
    handler, _ = env
    monkeypatch.setattr(
        "core.api.devmode_handler.post_chat_completions",
        lambda *a, **k: (True, 12, ""),
    )
    resp = await handler.handle_test_connection(
        FakeRequest(body={"device_id": "dev-A", "base_url": "https://a/v1", "model": "m", "key": "sk-x"})
    )
    body = _body(resp)
    assert body["ok"] is True and body["data"]["reachable"] is True
    assert isinstance(body["data"]["elapsed_ms"], int) and body["data"]["elapsed_ms"] >= 0


@pytest.mark.asyncio
async def test_AC_16_test_connection_failure_codes(env, monkeypatch):
    """AC-16：鉴权失败/模型不存在/超时三类返回可区分失败码。"""
    handler, _ = env
    cases = [(False, 3, "AUTH_FAILED"), (False, 3, "MODEL_NOT_FOUND"), (False, 10, "TIMEOUT")]
    for _, _, code in cases:
        monkeypatch.setattr(
            "core.api.devmode_handler.post_chat_completions",
            lambda *a, _code=code, **k: (False, 3, _code),
        )
        resp = await handler.handle_test_connection(
            FakeRequest(body={"device_id": "dev-A", "base_url": "https://a/v1", "model": "m", "key": "sk-x"})
        )
        body = _body(resp)
        assert body["ok"] is False and body["code"] == code


@pytest.mark.asyncio
async def test_AC_17_internal_address_rejected_before_outbound(env, monkeypatch):
    """AC-17：内网地址/非法协议在出站前拦截，零出站调用。"""
    handler, _ = env
    assert is_safe_llm_url("https://api.openai.com/v1") is True
    assert is_safe_llm_url("http://127.0.0.1:8000/v1") is True
    assert is_safe_llm_url("http://192.168.1.10/v1") is False
    assert is_safe_llm_url("ftp://example.com/v1") is False

    called = []

    def _forbidden(*args, **kwargs):
        called.append(1)
        return (True, 1, "")

    monkeypatch.setattr("core.api.devmode_handler.post_chat_completions", _forbidden)
    resp = await handler.handle_test_connection(
        FakeRequest(body={"device_id": "dev-A", "base_url": "http://192.168.1.10/v1", "model": "m", "key": "sk-x"})
    )
    assert _body(resp)["ok"] is False and _body(resp)["code"] == "INVALID_ADDRESS"
    assert called == [], "地址校验必须先于任何出站请求"


@pytest.mark.asyncio
async def test_AC_18_test_connection_does_not_mutate_saved_config(env, monkeypatch):
    """AC-18：测试连接前后已保存配置逐字段一致。"""
    handler, Session = env
    monkeypatch.setattr("core.api.devmode_handler.encrypt_key", lambda k: "cipher-" + k)
    monkeypatch.setattr("core.api.devmode_handler.mask_key", lambda k: "****" + k[-4:])
    monkeypatch.setenv("DEVICE_LLM_ENCRYPTION_KEY", "dummy")
    saved = await handler.handle_save_config(
        FakeRequest(body={
            "device_id": "dev-A", "enabled": True,
            "base_url": "https://api.example.com/v1", "model": "gpt-4o-mini", "key": "sk-1234567890abcd",
        })
    )
    assert _body(saved)["ok"] is True
    monkeypatch.setattr(
        "core.api.devmode_handler.post_chat_completions",
        lambda *a, **k: (True, 5, ""),
    )
    with Session() as s:
        before = s.query(DeviceLlmConfig).one().to_echo()
    await handler.handle_test_connection(
        FakeRequest(body={
            "device_id": "dev-A", "base_url": "https://api.example.com/v1",
            "model": "gpt-4o-mini", "key": "sk-1234567890abcd",
        })
    )
    with Session() as s:
        after = s.query(DeviceLlmConfig).one().to_echo()
    assert before == after
