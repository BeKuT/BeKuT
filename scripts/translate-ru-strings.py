import json
import time
from pathlib import Path

from googletrans import Translator

src_path = Path('C:/Users/user/AppData/Local/Temp/opencode/ru-strings.json')
out_path = Path('C:/Users/user/AppData/Local/Temp/opencode/translated-strings.json')
texts = json.loads(src_path.read_text(encoding='utf-8'))
languages = ['en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh-CN']
translator = Translator()
result = {}

for lang in languages:
    result[lang] = {}
    for start in range(0, len(texts), 50):
        chunk = texts[start:start + 50]
        try:
            translations = translator.translate(chunk, src='ru', dest=lang)
            for source, translated in zip(chunk, translations):
                result[lang][source] = translated.text
        except Exception as exc:
            print(f'{lang} chunk {start} failed: {exc}', flush=True)
            time.sleep(3)
            try:
                translations = translator.translate(chunk, src='ru', dest=lang)
                for source, translated in zip(chunk, translations):
                    result[lang][source] = translated.text
            except Exception as exc2:
                print(f'{lang} chunk {start} retry failed: {exc2}', flush=True)
                for source in chunk:
                    result[lang][source] = source
        time.sleep(0.7)
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')

print(out_path)
