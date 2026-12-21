"""上流のウサギのアイコンに 8 ビット風のサングラスを重ね、jack-rabbit のアイコンを作る。

    uv run python tools/make_icons.py

public/images/rabbit*.png を読み、public/images/jack-rabbit*.png を書く。元の画像は変えない。
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
IMAGES_DIR = ROOT / "public" / "images"

VARIANTS = ("rabbit_256", "rabbit_muted_256", "rabbit_app_256", "rabbit_app_1280")

# 1 文字が 1 ドット。# は黒、o は反射の白、. は透明。
SUNGLASSES = (
    "####################",
    ".#o#o####..#o#o####.",
    ".##o#o###..##o#o###.",
    "..##o#o#....##o#o#..",
    "...####......####...",
)
COLORS = {"#": (17, 17, 17, 255), "o": (255, 255, 255, 255)}

# 画像の幅を 32 ドットとしたときの、サングラスの左上の位置。どの画像でも両目がレンズに隠れる。
GRID = 32
LEFT = 6
TOP = 17


def put_sunglasses(icon: Image.Image) -> Image.Image:
    """アイコンの複製にサングラスを描いて返す。"""
    dot, remainder = divmod(icon.width, GRID)
    if icon.width != icon.height or remainder != 0:
        raise ValueError(f"{GRID} の倍数の正方形ではない: {icon.size}")

    result = icon.convert("RGBA")
    draw = ImageDraw.Draw(result)
    for row, line in enumerate(SUNGLASSES):
        for column, char in enumerate(line):
            if char not in COLORS:
                continue
            x = (LEFT + column) * dot
            y = (TOP + row) * dot
            draw.rectangle((x, y, x + dot - 1, y + dot - 1), fill=COLORS[char])
    return result


def main() -> None:
    for name in VARIANTS:
        output = IMAGES_DIR / f"jack-{name}.png"
        with Image.open(IMAGES_DIR / f"{name}.png") as icon:
            put_sunglasses(icon).save(output, optimize=True)
        print(output.relative_to(ROOT).as_posix())


if __name__ == "__main__":
    main()
