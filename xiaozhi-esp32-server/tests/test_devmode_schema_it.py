# -*- coding: utf-8 -*-
"""devmode · IP-4 / IT-4：迁移脚本 ↔ ORM ↔ schema.sql 三处一致。

运行：
    cd xiaozhi-esp32-server
    pytest tests/test_devmode_schema_it.py -v
"""
import os
import re
import sys
import tempfile

import pytest
from sqlalchemy import create_engine, inspect, text

SERVER_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SERVER_ROOT not in sys.path:
    sys.path.insert(0, SERVER_ROOT)

from core.user.database import Database  # noqa: E402
from core.user.models import DeviceLlmConfig  # noqa: E402  尚未存在 → 红灯

TABLE = "t_device_llm_configs"
EXPECTED_COLUMNS = {
    "id": "INTEGER",
    "user_id": "INTEGER",
    "device_id": "VARCHAR",
    "enabled": "INTEGER",
    "base_url": "VARCHAR",
    "model": "VARCHAR",
    "encrypted_key": "TEXT",
    "key_mask": "VARCHAR",
    "created_at": "TEXT",
    "updated_at": "TEXT",
}


def _fresh_db_url():
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    os.remove(path)
    return f"sqlite:///{path}", path


def _snapshot_columns():
    with open(os.path.join(SERVER_ROOT, "sql", "schema.sql"), encoding="utf-8") as fh:
        snapshot = fh.read()
    match = re.search(
        rf"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?{TABLE}\s*\((.*?)\);",
        snapshot,
        re.DOTALL | re.IGNORECASE,
    )
    assert match, f"schema.sql 缺少 {TABLE} 建表语句"
    names = set()
    for line in match.group(1).splitlines():
        line = line.strip().split("--", 1)[0].strip().rstrip(",")
        name = line.split()[0] if line else ""
        if name and name.upper() not in {"UNIQUE", "PRIMARY", "CONSTRAINT", "INDEX"}:
            names.add(name.lower())
    return names


def test_IT_4_schema_matches_migration_orm_snapshot():
    """IT-4：迁移实跑后表/字段/唯一约束/索引与快照、ORM 三处同口径。"""
    url, path = _fresh_db_url()
    try:
        db = Database()
        db.init(url=url)
        engine = db.engine
        insp = inspect(engine)

        assert insp.has_table(TABLE), f"迁移后缺少 {TABLE}"
        actual = {c["name"]: str(c["type"]).upper().split("(")[0] for c in insp.get_columns(TABLE)}
        assert set(actual) == set(EXPECTED_COLUMNS), f"字段集合不符：{actual}"
        for name, expected_type in EXPECTED_COLUMNS.items():
            assert actual[name].startswith(expected_type), f"{name} 类型 {actual[name]} 应为 {expected_type}"
        assert "key" not in actual and "repeat" not in actual, "字段名不得用保留字"

        pk = insp.get_pk_constraint(TABLE)
        assert pk["constrained_columns"] == ["id"], f"主键不符：{pk}"
        uniques = [u["column_names"] for u in insp.get_unique_constraints(TABLE)]
        assert ["user_id", "device_id"] in uniques, f"缺少 (user_id, device_id) 唯一约束：{uniques}"
        idx_names = {i["name"] for i in insp.get_indexes(TABLE)}
        assert "idx_dev_llm_user_device" in idx_names, f"缺少索引：{idx_names}"

        assert _snapshot_columns() == set(EXPECTED_COLUMNS), "schema.sql 快照字段与表不一致"
        assert {c.name for c in DeviceLlmConfig.__table__.columns} == set(EXPECTED_COLUMNS), "ORM 字段与表不一致"

        with engine.connect() as conn:
            rows = conn.execute(
                text("SELECT version FROM schema_migrations WHERE version = :v"),
                {"v": "20261207120000"},
            ).fetchall()
        assert rows, "迁移版本未记账"
    finally:
        if os.path.exists(path):
            os.remove(path)


def test_IT_4_unique_constraint_and_orm_roundtrip():
    """IT-4：ORM 写入可读回，重复 (user_id, device_id) 触发唯一约束。"""
    from sqlalchemy.exc import IntegrityError
    from sqlalchemy.orm import sessionmaker

    url, path = _fresh_db_url()
    try:
        db = Database()
        db.init(url=url)
        session = sessionmaker(bind=db.engine)()
        row = DeviceLlmConfig(
            user_id=7,
            device_id="dev-A",
            enabled=True,
            base_url="https://api.example.com/v1",
            model="gpt-4o-mini",
            encrypted_key="cipher",
            key_mask="sk-****abcd",
        )
        session.add(row)
        session.commit()
        got = session.query(DeviceLlmConfig).filter_by(user_id=7, device_id="dev-A").one()
        assert got.model == "gpt-4o-mini" and got.key_mask == "sk-****abcd"

        session.add(
            DeviceLlmConfig(
                user_id=7,
                device_id="dev-A",
                enabled=False,
                base_url="",
                model="",
                encrypted_key="",
                key_mask="",
            )
        )
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()
        session.close()
    finally:
        if os.path.exists(path):
            os.remove(path)
