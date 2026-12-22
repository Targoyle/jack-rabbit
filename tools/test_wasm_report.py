import json
from pathlib import Path

import wasm_report


def write_fixture(wasm_dir: Path) -> None:
    (wasm_dir / "simd").mkdir(parents=True)
    (wasm_dir / "baseline").mkdir(parents=True)
    (wasm_dir / "simd" / "core_bg.wasm").write_bytes(b"\x00asm" + bytes(1000))
    (wasm_dir / "baseline" / "core_bg.wasm").write_bytes(b"\x00asm" + bytes(range(256)))
    manifest = {
        "tiers": {
            "simd": {"wasm": "simd/core_bg.wasm", "targetFeatures": ["simd128"]},
            "baseline": {"wasm": "baseline/core_bg.wasm", "targetFeatures": []},
        }
    }
    (wasm_dir / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")


def test_measure_reads_every_tier_in_manifest_order(tmp_path: Path) -> None:
    write_fixture(tmp_path)

    sizes = wasm_report.measure(tmp_path)

    assert [size.tier for size in sizes] == ["simd", "baseline"]
    assert sizes[0].raw_bytes == 1004
    assert sizes[0].target_features == ("simd128",)
    # 同じバイトが続く入力は、gzip で大きく縮む。
    assert sizes[0].gzip_bytes < 100
    assert sizes[1].raw_bytes == 260


def test_measure_puts_the_signer_last(tmp_path: Path) -> None:
    write_fixture(tmp_path)
    (tmp_path / "signer").mkdir()
    (tmp_path / "signer" / "signer_bg.wasm").write_bytes(b"\x00asm" + bytes(10))
    manifest = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    manifest["signer"] = {"wasm": "signer/signer_bg.wasm"}
    (tmp_path / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")

    sizes = wasm_report.measure(tmp_path)

    assert [size.tier for size in sizes] == ["simd", "baseline", "signer"]
    assert sizes[2].raw_bytes == 14
    assert sizes[2].target_features == ()


def test_format_table_labels_the_default_feature_set(tmp_path: Path) -> None:
    write_fixture(tmp_path)

    table = wasm_report.format_table(wasm_report.measure(tmp_path))

    assert "| simd | simd128 | 1,004 |" in table
    assert "| baseline | (default) | 260 |" in table


def test_main_fails_when_wasm_is_not_built(tmp_path: Path, capsys) -> None:
    assert wasm_report.main(["--wasm-dir", str(tmp_path)]) == 1
    assert "manifest.json" in capsys.readouterr().err
