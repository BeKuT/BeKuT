import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
source = Image.open(ROOT / '0a5d588fb18f48918b9bb0b8d3b34daf_cleanup.png').convert('RGBA')

BG = (22, 13, 15)        # тёмный фон кольца
RING = (211, 18, 37)     # акцентный красный


def circle_crop(image, box, size):
    cropped = image.crop(box).resize((size, size), Image.LANCZOS)
    mask = Image.new('L', (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    result = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    result.paste(cropped, (0, 0), mask)
    return result


# Круглый аватар Адъютанта.
face = circle_crop(source, (96, 56, 576, 536), 512)
face.save(ROOT / 'assets' / 'brand' / 'adjoint-avatar.png', optimize=True)


def ringed_icon(size, inner_ratio=0.9):
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    draw.ellipse((0, 0, size - 1, size - 1), fill=BG)
    pad = int(size * (1 - inner_ratio) / 2)
    inner = circle_crop(source, (64, 24, 656, 616), size - pad * 2)
    canvas.paste(inner, (pad, pad), inner)
    # Тонкое красное кольцо по краю.
    draw.ellipse((2, 2, size - 3, size - 3), outline=RING + (255,), width=max(2, size // 64))
    return canvas


favicon = ringed_icon(512)
favicon.save(ROOT / 'favicon.png', optimize=True)
favicon.save(
    ROOT / 'favicon.ico',
    format='ICO',
    sizes=[(16, 16), (32, 32), (48, 48), (180, 180)],
)

# Apple touch-иконка остаётся квадратной.
square = source.crop((64, 24, 656, 616)).resize((180, 180), Image.LANCZOS)
square.save(ROOT / 'apple-touch-icon.png', optimize=True)

print('ok', favicon.size)
