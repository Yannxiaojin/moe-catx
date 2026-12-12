# -*- coding: utf-8 -*-
"""AC-11：睡眠清单登记六个各有真实 manifest.json 的场景（20261108_sleep-real-e2e）。

单测只核真实磁盘资源结构与字段取值，不连服务端、不造假数据；
真实三端链路的断言由 tests/it/test_sleep_real_three_end.py（IT-12）承载。
"""
import json
import os
import zlib
from pathlib import Path

import pytest

SERVER_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SLEEP_DIR = os.path.join(SERVER_ROOT, "data", "sleep")
EXPECTED_IDS = ("rain", "ocean", "forest", "fireplace", "purr", "cafe")


def _load_index():
    with open(os.path.join(SLEEP_DIR, "index.json"), "r", encoding="utf-8") as f:
        return json.load(f)


def test_AC_11_index_registers_exactly_six_real_scenes():
    """清单恰六项，每项字段齐全且类型正确，pack 与真实容器同名。"""
    index = _load_index()
    assert isinstance(index, dict), "index.json 应为对象"
    assets = index.get("assets")
    assert isinstance(assets, list), "assets 应为数组而非字符串"
    assert len(assets) == len(EXPECTED_IDS), f"清单应登记 6 个场景，实际 {len(assets)}"
    assert tuple(sorted(a.get("id") for a in assets)) == tuple(sorted(EXPECTED_IDS))

    for entry in assets:
        assert isinstance(entry, dict), "场景条目应为对象"
        for key in ("id", "name", "path", "cover", "pack"):
            assert isinstance(entry.get(key), str) and entry[key].strip(), (
                f"{entry.get('id')} 的 {key} 应为非空字符串"
            )
        scene_dir = os.path.join(SLEEP_DIR, entry["path"])
        assert os.path.isdir(scene_dir), f"场景目录不存在: {scene_dir}"
        pack_path = os.path.join(scene_dir, entry["pack"])
        assert os.path.isfile(pack_path) and os.path.getsize(pack_path) > 0
        with open(pack_path, "rb") as f:
            assert f.read(4) == b"SLTP", f"容器魔数不真实: {pack_path}"


@pytest.mark.parametrize("scene_id", EXPECTED_IDS)
def test_AC_11_manifest_points_to_real_music_and_bg(scene_id):
    """manifest.json 真实存在，music/bg 指向仓内真实非空文件（非静音/占位造假）。"""
    scene_dir = os.path.join(SLEEP_DIR, scene_id)
    manifest_path = os.path.join(scene_dir, "manifest.json")
    assert os.path.isfile(manifest_path), f"缺少真实 manifest.json: {manifest_path}"
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)
    assert isinstance(manifest, dict), "manifest 应为对象"
    for key in ("music", "bg"):
        rel = manifest.get(key)
        assert isinstance(rel, str) and rel.strip(), f"manifest.{key} 应为非空字符串"
        abs_path = os.path.normpath(os.path.join(scene_dir, rel))
        assert abs_path.startswith(scene_dir + os.sep), f"{key} 越界: {rel}"
        assert os.path.isfile(abs_path), f"{key} 指向的文件不存在: {abs_path}"
        assert os.path.getsize(abs_path) > 0, f"{key} 指向空文件: {abs_path}"


@pytest.mark.parametrize("scene_id", EXPECTED_IDS)
def test_scene_sound_animation_and_app_cover_match(scene_id):
    folder = Path(SLEEP_DIR) / scene_id
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["music"] == f"{scene_id}.mp3"
    assert manifest["bg"] == f"sleep_{scene_id}.jpg"
    cover = (folder / manifest["bg"]).read_bytes()
    pack = (folder / f"sleep_{scene_id}.sltp").read_bytes()
    fxz = (folder / f"sleep_{scene_id}.fxz").read_bytes()
    assert cover in pack and fxz in pack
    assert zlib.decompress(fxz[8:]) == (folder / f"sleep_{scene_id}.fx").read_bytes()
    mobile = Path(SERVER_ROOT).parent / "xiaozhi-esp32-mobile/src/assets/images/sleep"
    assert (mobile / f"scene-{scene_id}.jpg").read_bytes() == cover
