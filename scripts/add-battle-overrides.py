import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
path = Path(__file__).resolve().parent / 'i18n-game-overrides.json'
data = json.loads(path.read_text(encoding='utf-8'))
values = {
    'en': ('· Squadron battle', '· Squadron battle · current session'),
    'uk': ('· Полковий бій', '· Полковий бій · поточна сесія'),
    'de': ('· Staffelgefecht', '· Staffelgefecht · aktuelle Sitzung'),
    'fr': ("· Bataille d'escadrille", "· Bataille d'escadrille · session en cours"),
    'es': ('· Batalla de escuadrón', '· Batalla de escuadrón · sesión actual'),
    'it': ('· Battaglia di squadriglia', '· Battaglia di squadriglia · sessione corrente'),
    'pl': ('· Bitwa eskadry', '· Bitwa eskadry · bieżąca sesja'),
    'tr': ('· Filo savaşı', '· Filo savaşı · mevcut oturum'),
    'zh': ('· 中队战', '· 中队战 · 当前会话'),
}
for lang, (short, live) in values.items():
    bucket = data.setdefault(lang, {})
    bucket['· Полковой бой'] = short
    bucket['· Полковой бой · текущая сессия'] = live
path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
print('ok')
