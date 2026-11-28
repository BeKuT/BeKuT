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

for lang in languages:
    result[lang] = {}
    for index, source in enumerate(texts):
        query = urllib.parse.quote(source)
        url = f'https://api.mymemory.translated.net/get?q={query}&langpair=ru|{lang}'
        translated = None
        for attempt in range(3):
            try:
                with urllib.request.urlopen(url, timeout=25) as response:
                    data = json.load(response)
                candidate = (data.get('responseData') or {}).get('translatedText')
                if candidate and candidate.strip().lower() != source.strip().lower():
                    translated = candidate.strip()
                break
            except Exception as exc:
                print(f'{lang} {index} failed: {exc}', flush=True)
                time.sleep(2 + attempt)
        result[lang][source] = translated or source
        if index % 10 == 0:
            out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        time.sleep(0.35)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')

print(out_path)
