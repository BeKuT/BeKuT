import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
temp = Path('C:/Users/user/AppData/Local/Temp/opencode')
source_path = temp / 'i18n.json'
manual_path = temp / 'manual-dicts.json'
out_path = ROOT / 'assets' / 'site-i18n-dicts.js'

catalogue = json.loads(source_path.read_text(encoding='utf-8'))
manual = json.loads(manual_path.read_text(encoding='utf-8'))

langs = ['en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh']
merged = {lang: {} for lang in langs}

for source, per_lang in catalogue.items():
    if not isinstance(per_lang, dict):
        continue
    for lang in langs:
        text = per_lang.get(lang)
        if not isinstance(text, str):
            continue
        clean = text.strip()
        if not clean or clean == source.strip():
            continue
        merged[lang][source] = clean

override_path = Path(__file__).resolve().parent / 'i18n-overrides.json'
overrides = json.loads(override_path.read_text(encoding='utf-8'))

game_override_path = Path(__file__).resolve().parent / 'i18n-game-overrides.json'
game_overrides = json.loads(game_override_path.read_text(encoding='utf-8'))
for lang, entries in game_overrides.items():
    overrides.setdefault(lang, {}).update(entries or {})

# Ручные переводы главной страницы приоритетнее.
for lang, entries in manual.items():
    if lang not in merged or not isinstance(entries, dict):
        continue
    for source, text in entries.items():
        if isinstance(text, str) and text.strip() and text.strip() != source.strip():
            merged[lang][source] = text.strip()

# Корректировки машинного перевода и недостающие служебные строки.
for lang, entries in overrides.items():
    if lang not in merged:
        continue
    for source, text in entries.items():
        if isinstance(text, str) and text.strip():
            merged[lang][source] = text.strip()

payload = {lang: merged[lang] for lang in langs if merged[lang]}

meta_path = temp / 'meta.json'
meta_override_path = Path(__file__).resolve().parent / 'i18n-meta-overrides.json'
page_meta = {}
if meta_path.exists():
    raw_meta = json.loads(meta_path.read_text(encoding='utf-8'))
    for page, values in raw_meta.items():
        page_meta[page] = {'ru': None}
        for lang in langs:
            candidate = values.get(lang) or values.get('zh-CN' if lang == 'zh' else lang)
            if candidate:
                page_meta[page][lang] = candidate

if meta_override_path.exists():
    overrides_meta = json.loads(meta_override_path.read_text(encoding='utf-8'))
    for page, values in overrides_meta.items():
        bucket = page_meta.setdefault(page, {'ru': None})
        for lang, candidate in values.items():
            key = 'zh' if lang == 'zh-CN' else lang
            bucket[key] = candidate

chunks = [
    '/* Generated from the site string catalogue. Do not edit by hand. */\n',
    'window.__SITE_I18N__ = ' + json.dumps(payload, ensure_ascii=False, indent=2) + ';\n',
]
if page_meta:
    chunks.append('window.__SITE_I18N_META__ = ' + json.dumps(page_meta, ensure_ascii=False, indent=2) + ';\n')

out_path.write_text(''.join(chunks), encoding='utf-8')

print(out_path)
print({lang: len(payload.get(lang, {})) for lang in langs})
print(out_path.stat().st_size, 'bytes')
