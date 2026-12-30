"""生成 PWA 图标（拾音 SHIYIN）。

用法：
    uv run --quiet --with pillow python web/scripts/make_icons.py

产物（web/public/）：
    icons/icon-192.png           用途 any（圆角方块）
    icons/icon-512.png           用途 any（圆角方块）
    icons/icon-maskable-512.png  用途 maskable（满版背景，图案留出安全区）
    apple-touch-icon.png         iOS 主屏图标（180×180，满版，由系统切圆角）

图形与 web/public/favicon.svg 一致：落日橘圆角方块 + 四根声波柱。
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
ORANGE = "#FF6B3D"
INK = "#1B0A04"
SUPERSAMPLE = 4

# favicon.svg（64×64 坐标系）：(x, y, w, h, rx)
BARS = [
    (19.5, 27.0, 4.0, 10.0, 2.0),
    (26.5, 21.5, 4.0, 21.0, 2.0),
    (33.5, 24.5, 4.0, 15.0, 2.0),
    (40.5, 28.5, 4.0, 7.0, 2.0),
]
LOGO_CENTER = (32.0, 32.0)


def render(size: int, *, rounded: bool, logo_scale: float = 1.0) -> Image.Image:
    """先按 4 倍超采样绘制，再缩小，得到平滑边缘。"""
    big = size * SUPERSAMPLE
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    k = big / 64.0

    if rounded:
        draw.rounded_rectangle((0, 0, big - 1, big - 1), radius=17 * k, fill=ORANGE)
    else:
        draw.rectangle((0, 0, big - 1, big - 1), fill=ORANGE)

    cx, cy = LOGO_CENTER
    for x, y, w, h, rx in BARS:
        # 以图案中心为基准缩放
        x0 = (cx + (x - cx) * logo_scale) * k
        y0 = (cy + (y - cy) * logo_scale) * k
        x1 = (cx + (x + w - cx) * logo_scale) * k
        y1 = (cy + (y + h - cy) * logo_scale) * k
        draw.rounded_rectangle((x0, y0, x1, y1), radius=rx * logo_scale * k, fill=INK)

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    icons = PUBLIC / "icons"
    icons.mkdir(parents=True, exist_ok=True)

    render(192, rounded=True).save(icons / "icon-192.png", optimize=True)
    render(512, rounded=True).save(icons / "icon-512.png", optimize=True)
    render(512, rounded=False, logo_scale=0.82).save(icons / "icon-maskable-512.png", optimize=True)
    render(180, rounded=False).convert("RGB").save(PUBLIC / "apple-touch-icon.png", optimize=True)

    for f in [icons / "icon-192.png", icons / "icon-512.png", icons / "icon-maskable-512.png", PUBLIC / "apple-touch-icon.png"]:
        print(f"{f.relative_to(ROOT)}  {f.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()
