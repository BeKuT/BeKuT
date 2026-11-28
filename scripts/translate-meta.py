import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

HEADERS = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}
langs = ['en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh-CN']

items = {
    'lineups': {
        'ru': ('Составы полковых боёв — 85squadron', 'Поиск составов полковых боёв War Thunder по топ-800 полков: карта, соперник, техника игроков и очки.'),
    },
    'members': {
        'ru': ('85squadron — Личный кабинет', 'Личный кабинет участника 85squadron: статус, роли и история заявок.'),
    },
    'dashboard': {
        'ru': ('85squadron — Панель управления', 'Панель управления ботом и сервером 85squadron: команды, тикеты, роли и модерация.'),
    },
}

out = {}
for page, values in items.items():
    out[page] = {}
    for lang in langs:
        title, description = values['ru']
        url = (
            'https://translate.googleapis.com/translate_a/single?client=gtx'
            f'&sl=ru&tl={lang}&dt=t&q=' + urllib.parse.quote(title + '\n' + description)
        )
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=30) as response:
            data = json.load(response)
        merged = ''.join(seg[0] for seg in data[0] if seg and isinstance(seg[0], str))
        lines = merged.split('\n')
        out[page][lang] = {
            'title': lines[0].strip() if lines else title,
            'description': lines[1].strip() if len(lines) > 1 else description,
        }
        time.sleep(0.3)

Path('C:/Users/user/AppData/Local/Temp/opencode/meta.json').write_text(
    json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8'
)
print(json.dumps(out, ensure_ascii=False))
