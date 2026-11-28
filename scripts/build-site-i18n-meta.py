import json
from pathlib import Path

meta = json.loads(Path('C:/Users/user/AppData/Local/Temp/opencode/meta.json').read_text(encoding='utf-8'))
langs = ['en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh']
out = []
for page, values in meta.items():
    entries = {'ru': None}
    for lang in langs:
        if lang in values:
            entries[lang] = values[lang]
    out.append({
        'page': page,
        'script': 'window.__SITE_I18N_META__ = ' + json.dumps(entries, ensure_ascii=False) + ';',
    })
Path('C:/Users/user/AppData/Local/Temp/opencode/meta-scripts.json').write_text(
    json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8'
)
print('ok')
