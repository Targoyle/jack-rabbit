"""public/wasm/manifest.json を読み、wasm のサイズを表にする。コアは階層ごと、署名用は 1 つ。

    uv run python tools/wasm_report.py
    uv run python tools/wasm_report.py --json

転送量の目安として、gzip で圧縮したサイズも出す。
"""

import argparse
import gzip
import json
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_WASM_DIR = ROOT / "public" / "wasm"


@dataclass(frozen=True)
class TierSize:
    tier: str
    target_features: tuple[str, ...]
    raw_bytes: int
    gzip_bytes: int


def measure(wasm_dir: Path) -> list[TierSize]:
    """manifest.json に載っている wasm を読み、サイズを測る。署名用（階層は無い）は最後に並べる。"""
    manifest = json.loads((wasm_dir / "manifest.json").read_text(encoding="utf-8"))
    sizes = []
    modules = list(manifest["tiers"].items())
    if "signer" in manifest:
        modules.append(("signer", manifest["signer"]))
    for tier, info in modules:
        data = (wasm_dir / info["wasm"]).read_bytes()
        sizes.append(
            TierSize(
                tier=tier,
                target_features=tuple(info.get("targetFeatures", [])),
                raw_bytes=len(data),
                # mtime を固定して、同じ入力なら同じサイズになるようにする。
                gzip_bytes=len(gzip.compress(data, compresslevel=9, mtime=0)),
            )
        )
    return sizes


def format_table(sizes: list[TierSize]) -> str:
    """Markdown の表にする。"""
    lines = [
        "| tier | target features | bytes | gzip |",
        "|---|---|---:|---:|",
    ]
    for size in sizes:
        features = ", ".join(size.target_features) or "(default)"
        lines.append(f"| {size.tier} | {features} | {size.raw_bytes:,} | {size.gzip_bytes:,} |")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="wasm のサイズを表にする。")
    parser.add_argument("--json", action="store_true", help="JSON で出力する")
    parser.add_argument("--wasm-dir", type=Path, default=DEFAULT_WASM_DIR)
    args = parser.parse_args(argv)

    if not (args.wasm_dir / "manifest.json").exists():
        print(
            f"manifest.json が無い: {args.wasm_dir}\n先に node scripts/buildWasm.mjs を実行する。",
            file=sys.stderr,
        )
        return 1

    sizes = measure(args.wasm_dir)
    if args.json:
        print(json.dumps([asdict(size) for size in sizes], indent=2))
    else:
        print(format_table(sizes))
    return 0


if __name__ == "__main__":
    sys.exit(main())
