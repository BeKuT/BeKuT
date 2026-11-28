import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parent.parent

for name in ['index.html', 'lineups.html', 'members.html', 'dashboard.html']:
    path = ROOT / name
    text = path.read_text(encoding='utf-8')
    text = text.replace(
        '<link rel="icon" type="image/png" href="/favicon.png?v=20261129k">',
        '<link rel="icon" type="image/png" sizes="512x512" href="/favicon.png?v=20261130a">\n'
        '    <link rel="shortcut icon" href="/favicon.ico?v=20261130a">'
    ).replace('apple-touch-icon.png?v=20261129k', 'apple-touch-icon.png?v=20261130a')
    path.write_text(text, encoding='utf-8')
    print(name, 'ok')

win = ROOT / 'win-index.html'
text = win.read_text(encoding='utf-8')
text = text.replace(
    '<link rel="icon" type="image/png" href="/favicon.png?v=20261129k" />',
    '<link rel="icon" type="image/png" sizes="512x512" href="/favicon.png?v=20261130a" />\n'
    '    <link rel="shortcut icon" href="/favicon.ico?v=20261130a" />'
).replace('apple-touch-icon.png?v=20261129k', 'apple-touch-icon.png?v=20261130a')
win.write_text(text, encoding='utf-8')
print('win-index.html ok')
