# -*- coding: utf-8 -*-
"""devmode · AC-19：设备解绑时物理删除自定义大模型配置（先写后实现）。"""
import os
import sys
import tempfile

import pytest
from sqlalchemy.orm import sessionmaker

SERVER_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SERVER_ROOT not in sys.path:
    sys.path.insert(0, SERVER_ROOT)

from core.user.database import Database  # noqa: E402
from core.user.device import DeviceService  # noqa: E402
from core.user.models import Device, DeviceLlmConfig  # noqa: E402


@pytest.fixture
def env(monkeypatch):
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    os.remove(path)
    db = Database()
    db.init(url=f"sqlite:///{path}")
    Session = sessionmaker(bind=db.engine)
    with Session() as s:
        s.add(Device(user_id=7, device_id="dev-A", device_name="A"))
        s.add(Device(user_id=7, device_id="dev-B", device_name="B"))
        s.add(DeviceLlmConfig(
            user_id=7, device_id="dev-A", enabled=1,
            base_url="https://a.example/v1", model="model-a",
            encrypted_key="cipher-a", key_mask="****abcd",
        ))
        s.add(DeviceLlmConfig(
            user_id=7, device_id="dev-B", enabled=1,
            base_url="https://b.example/v1", model="model-b",
            encrypted_key="cipher-b", key_mask="****efgh",
        ))
        s.commit()
    monkeypatch.setattr("core.user.device.get_session", Session)
    try:
        yield Session
    finally:
        if os.path.exists(path):
            os.remove(path)


def test_AC_19_unbind_physically_deletes_config_and_spares_other_devices(env):
    """AC-19：解绑后该设备配置行不存在（含密文与掩码），其它设备逐字段不变。"""
    Session = env
    result = DeviceService().unbind_device(7, "dev-A")
    assert result["success"] is True
    with Session() as s:
        assert s.query(DeviceLlmConfig).filter_by(user_id=7, device_id="dev-A").count() == 0
        other = s.query(DeviceLlmConfig).filter_by(user_id=7, device_id="dev-B").one()
        assert (other.base_url, other.model, other.encrypted_key, other.key_mask) == (
            "https://b.example/v1", "model-b", "cipher-b", "****efgh",
        )


def test_AC_19_delete_failure_warns_but_does_not_block_unbind(env, monkeypatch):
    """AC-19：配置删除失败记告警但不阻断解绑主流程。"""
    Session = env

    def _boom(*args, **kwargs):
        raise RuntimeError("delete failed")

    monkeypatch.setattr(DeviceService, "_delete_llm_config", _boom)
    result = DeviceService().unbind_device(7, "dev-A")
    assert result["success"] is True
    with Session() as s:
        assert s.query(Device).filter_by(user_id=7, device_id="dev-A").count() == 0
