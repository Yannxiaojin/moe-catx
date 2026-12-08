# -*- coding: utf-8 -*-
"""devmode 服务端集成测试 IT-1 / IT-2 / IT-3 / IT-5（真实链路档）。

真实 aiohttp 服务（port=0 系统分配）+ 真实 JWT 中间件 + 干净临时库 +
本地桩兼容接口；禁占 8000/8003/8013，禁连 data/xiaozhi.db。
"""
import asyncio
import base64
import json
import os
import sys
import tempfile
import time

import aiohttp
import jwt
import pytest
import pytest_asyncio
from aiohttp import web
from sqlalchemy.orm import sessionmaker

SERVER_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SERVER_ROOT not in sys.path:
    sys.path.insert(0, SERVER_ROOT)

from core.api.auth_middleware import create_auth_middleware  # noqa: E402
from core.api.devmode_handler import DevModeHandler  # noqa: E402
from core.user.database import Database  # noqa: E402
from core.user.device import DeviceService  # noqa: E402
from core.user.models import Device, DeviceLlmConfig  # noqa: E402
from core.utils.devmode_llm import load_devmode_llm_config  # noqa: E402

SECRET = "devmode-it-jwt-secret"


@pytest_asyncio.fixture
async def env(monkeypatch):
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
        s.add(Device(user_id=7, device_id="dev-A", device_name="A"))
        s.add(Device(user_id=7, device_id="dev-B", device_name="B"))
        s.add(Device(user_id=9, device_id="dev-C", device_name="C"))
        s.commit()
    for target in (
        "core.api.devmode_handler.get_session",
        "core.utils.devmode_llm.get_session",
        "core.user.device.get_session",
    ):
        monkeypatch.setattr(target, Session)

    # conftest 的 patch_token 把身份固定为 1；IT 需真实 JWT 才能验双账号越权
    def _real_decode(token, config=None):
        return jwt.decode(token, SECRET, algorithms=["HS256"])

    monkeypatch.setattr("core.user.jwt_util.decode_token", _real_decode)

    config = {
        "auth": {"jwt_secret": SECRET},
        "server": {"auth_key": ""},
    }
    handler = DevModeHandler(config)
    app = web.Application(middlewares=[create_auth_middleware(config)])
    app.add_routes([
        web.get("/xiaozhi/device/llm-config", handler.handle_get_config),
        web.post("/xiaozhi/device/llm-config", handler.handle_save_config),
        web.post("/xiaozhi/device/llm-config/test", handler.handle_test_connection),
    ])
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]
    try:
        yield {
            "base": f"http://127.0.0.1:{port}",
            "session": Session,
            "config": config,
        }
    finally:
        await runner.cleanup()
        if os.path.exists(path):
            os.remove(path)


def _headers(user_id):
    token = jwt.encode({"sub": str(user_id), "exp": time.time() + 3600}, SECRET, algorithm="HS256")
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


async def _save(base, user_id, device_id, enabled=True, url="https://a.example/v1", model="model-a", key="sk-1234567890abcd"):
    async with aiohttp.ClientSession() as sess:
        async with sess.post(
            f"{base}/xiaozhi/device/llm-config",
            headers=_headers(user_id),
            json={"device_id": device_id, "enabled": enabled, "base_url": url, "model": model, "key": key},
        ) as resp:
            return resp.status, await resp.json()


class TestIT1SaveReadAndAuth:
    """IT-1：真实 HTTP 请求→鉴权→加密→落库→掩码回读→双账号越权→关闭态。"""

    @pytest.mark.asyncio
    async def test_IT_1(self, env):
        base, Session = env["base"], env["session"]
        status, body = await _save(base, 7, "dev-A")
        assert status == 200 and body["ok"] is True
        assert body["data"]["key_mask"] == "****abcd"
        with Session() as s:
            row = s.query(DeviceLlmConfig).filter_by(user_id=7, device_id="dev-A").one()
            assert "sk-1234567890abcd" not in row.encrypted_key
            assert row.encrypted_key and row.key_mask == "****abcd"

        async with aiohttp.ClientSession() as sess:
            async with sess.get(
                f"{base}/xiaozhi/device/llm-config?device_id=dev-A", headers=_headers(7)
            ) as resp:
                got = await resp.json()
            assert got["ok"] is True and got["data"]["model"] == "model-a"
            assert "sk-1234567890abcd" not in json.dumps(got, ensure_ascii=False)

            async with sess.get(
                f"{base}/xiaozhi/device/llm-config?device_id=dev-A", headers=_headers(9)
            ) as resp:
                denied = await resp.json()
            assert denied["ok"] is False and resp.status == 404

        status, body = await _save(base, 7, "dev-A", enabled=False)
        assert status == 200 and body["data"]["enabled"] is False
        with Session() as s:
            row = s.query(DeviceLlmConfig).filter_by(user_id=7, device_id="dev-A").one()
            assert row.enabled == 0


class TestIT2SessionOverride:
    """IT-2：两台设备真实配置 → 会话读取互不影响。"""

    @pytest.mark.asyncio
    async def test_IT_2(self, env):
        base, Session = env["base"], env["session"]
        await _save(base, 7, "dev-A", url="https://a.example/v1", model="model-a")
        await _save(base, 7, "dev-B", url="https://b.example/v1", model="model-b")
        cfg_a = load_devmode_llm_config("dev-A")
        cfg_b = load_devmode_llm_config("dev-B")
        assert cfg_a["model_name"] == "model-a" and cfg_a["api_key"] == "sk-1234567890abcd"
        assert cfg_b["model_name"] == "model-b" and cfg_b["base_url"] == "https://b.example/v1"
        assert load_devmode_llm_config("dev-C") is None


class TestIT3TestConnection:
    """IT-3：本地桩兼容接口真实 HTTP 出站 → 成功/失败码；内网零出站。"""

    @pytest.mark.asyncio
    async def test_IT_3(self, env):
        base = env["base"]
        stub = web.Application()

        async def _ok(request):
            return web.json_response({"choices": [{"message": {"content": "pong"}}]})

        async def _unauthorized(request):
            return web.json_response({"error": "bad key"}, status=401)

        stub.add_routes([
            web.post("/v1/chat/completions", _ok),
            web.post("/bad/chat/completions", _unauthorized),
        ])
        runner = web.AppRunner(stub)
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        port = site._server.sockets[0].getsockname()[1]
        try:
            async with aiohttp.ClientSession() as sess:
                for path, expect in (("/v1", True), ("/bad", False)):
                    async with sess.post(
                        f"{base}/xiaozhi/device/llm-config/test",
                        headers=_headers(7),
                        json={
                            "device_id": "dev-A",
                            "base_url": f"http://127.0.0.1:{port}{path}",
                            "model": "m", "key": "sk-x",
                        },
                    ) as resp:
                        body = await resp.json()
                    assert body["ok"] is expect, body
                    if expect:
                        assert isinstance(body["data"]["elapsed_ms"], int)
                    else:
                        assert body["code"] == "AUTH_FAILED"

                async with sess.post(
                    f"{base}/xiaozhi/device/llm-config/test",
                    headers=_headers(7),
                    json={
                        "device_id": "dev-A", "base_url": "http://192.168.1.10/v1",
                        "model": "m", "key": "sk-x",
                    },
                ) as resp:
                    denied = await resp.json()
                assert denied["code"] == "INVALID_ADDRESS"
        finally:
            await runner.cleanup()


class TestIT5UnbindPhysicalDelete:
    """IT-5：真实解绑→物理删除→回读未配置→默认模型→其它设备不变。"""

    @pytest.mark.asyncio
    async def test_IT_5(self, env):
        base, Session = env["base"], env["session"]
        await _save(base, 7, "dev-A")
        await _save(base, 7, "dev-B", url="https://b.example/v1", model="model-b")
        result = DeviceService().unbind_device(7, "dev-A")
        assert result["success"] is True
        with Session() as s:
            assert s.query(DeviceLlmConfig).filter_by(user_id=7, device_id="dev-A").count() == 0
        assert load_devmode_llm_config("dev-A") is None
        assert load_devmode_llm_config("dev-B")["model_name"] == "model-b"
