import re
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parent.parent

old_pattern = re.compile(r'<link rel="icon" href="data:image/svg\+xml,[^>]*>')
new_links = (
    '<link rel="icon" type="image/png" sizes="512x512" href="/favicon.png?v=20261130a">\n'
    '    <link rel="shortcut icon" href="/favicon.ico?v=20261130a">\n'
    '    <link rel="apple-touch-icon" href="/apple-touch-icon.png?v=20261130a">'
)

for name in ['index.html', 'lineups.html', 'members.html', 'dashboard.html']:
    path = ROOT / name
    text = path.read_text(encoding='utf-8')
    updated, count = old_pattern.subn(new_links, text)
    if count != 1:
        raise SystemExit(f'{name}: expected 1 favicon link, found {count}')
    path.write_text(updated, encoding='utf-8')
    print(name, 'ok')

win = ROOT / 'win-index.html'
text = win.read_text(encoding='utf-8')
text = text.replace(
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml" />',
    '<link rel="icon" type="image/png" href="/favicon.png?v=20261129k" />'
).replace(
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png" />',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png?v=20261129k" />'
)
win.write_text(text, encoding='utf-8')
print('win-index.html ok')
