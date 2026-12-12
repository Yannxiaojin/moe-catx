"""校验中文星期表盘包及普通主题包解析能力。"""
import datetime
import json
import os

from core.utils.clock_package import resolve_today_theme_idx
from core.utils.clock_import import validate_clkp_file

CLOCK_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "data", "clock")
DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")

# 普通包的协议仍支持。使用测试数据，不在生产目录重新注册退役包。
EXPECTED_NORMAL_PACKAGES = {
    "cat-classic": {"name": "经典款", "default_theme_id": "monday"},
    "cat-minimal": {"name": "极简款", "default_theme_id": "sunday"},
}


def _load_index() -> dict:
    with open(os.path.join(CLOCK_DIR, "index.json"), encoding="utf-8") as f:
        return json.load(f)


def _theme_dir_of(index: dict, theme_id: str) -> str:
    for c in index["clocks"]:
        if c["id"] == theme_id:
            return os.path.join(CLOCK_DIR, c["path"])
    raise AssertionError(f"index.json 无主题 id: {theme_id}")


def test_only_chinese_week_package_registered_with_real_containers():
    index = _load_index()
    assert [p["id"] for p in index["packages"]] == ["cat-week-7d-cn"]
    package = index["packages"][0]
    assert package["package_type"] == "week"
    assert package["default_theme_id"] == "cn-monday"
    assert package["weekdays"] == {str(i): "cn-" + day for i, day in enumerate(DAYS, 1)}
    assert [c["id"] for c in index["clocks"]] == ["cn-" + day for day in DAYS]
    assert os.path.isfile(os.path.join(CLOCK_DIR, package["id"], package["cover"]))
    for item in index["clocks"]:
        folder = _theme_dir_of(index, item["id"])
        assert validate_clkp_file(os.path.join(folder, "clock.bin"))[0]
        assert os.path.getsize(os.path.join(folder, item["cover"])) > 0


def test_ac27_apply_normal_package_resolves_default_theme():
    for pkg_id, expected in EXPECTED_NORMAL_PACKAGES.items():
        pkg = dict(expected, id=pkg_id, package_type="normal")
        for day in range(7):
            result = resolve_today_theme_idx([pkg], pkg_id, datetime.date(2026, 12, 7 + day))
            assert result.ok and result.theme_id == expected["default_theme_id"]


def test_ac27_apply_week_package_resolves_by_weekday():
    week = _load_index()["packages"][0]
    for i, day in enumerate(DAYS):
        result = resolve_today_theme_idx([week], week["id"], datetime.date(2026, 12, 7 + i))
        assert result.ok and result.theme_id == "cn-" + day
