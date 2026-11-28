import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
source = Image.open(ROOT / '0a5d588fb18f48918b9bb0b8d3b34daf_cleanup.png').convert('RGBA')
square = source.crop((64, 24, 656, 616)).resize((512, 512), Image.LANCZOS)

out = ROOT / 'favicon.ico'
square.save(out, format='ICO', sizes=[(16, 16), (32, 32), (48, 48), (180, 180)])
print(out, out.stat().st_size)
