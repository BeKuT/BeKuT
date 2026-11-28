import json
import time
import urllib.parse
import urllib.request
from pathlib import Path

src_path = Path('C:/Users/user/AppData/Local/Temp/opencode/ru-strings.json')
out_path = Path('C:/Users/user/AppData/Local/Temp/opencode/translated-strings.json')
texts = json.loads(src_path.read_text(encoding='utf-8'))
languages = ['en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh-CN']
result = {}

HEADERS = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}


def translate(chunk, lang):
    joined = '\n'.join(chunk)
    url = (
        'https://translate.googleapis.com/translate_a/single?client=gtx'
        f'&sl=ru&tl={lang}&dt=t&q=' + urllib.parse.quote(joined)
    )
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=30) as response:
        data = json.load(response)
    parts = []
    for item in data[0]:
        if item and isinstance(item[0], str):
            parts.append(item[0])
    merged = ''.join(parts)
    lines = merged.split('\n')
    if len(lines) != len(chunk):
        # Фолбэк: переводим по одному, чтобы не потерять соответствие.
        solo = []
        for text in chunk:
            solo_url = (
                'https://translate.googleapis.com/translate_a/single?client=gtx'
                f'&sl=ru&tl={lang}&dt=t&q=' + urllib.parse.quote(text)
            )
            solo_req = urllib.request.Request(solo_url, headers=HEADERS)
            with urllib.request.urlopen(solo_req, timeout=30) as response:
                solo_data = json.load(response)
            solo.append(''.join(seg[0] for seg in solo_data[0] if seg and isinstance(seg[0], str)))
            time.sleep(0.25)
        return solo
    return lines


for lang in languages:
    result[lang] = {}
    for start in range(0, len(texts), 40):
        chunk = texts[start:start + 40]
        try:
            lines = translate(chunk, lang)
        except Exception as exc:
            print(f'{lang} {start} failed: {exc}', flush=True)
            time.sleep(4)
            try:
                lines = translate(chunk, lang)
            except Exception as exc2:
                print(f'{lang} {start} retry failed: {exc2}', flush=True)
                lines = list(chunk)
        for source, line in zip(chunk, lines):
            clean = line.strip()
            result[lang][source] = clean or source
        out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        time.sleep(0.4)

print(out_path)
