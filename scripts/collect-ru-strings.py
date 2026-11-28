import json
import re
from pathlib import Path

files = ['index.html', 'lineups.html', 'members.html', 'dashboard.html']
skip_files = {'index.before-8765.html', 'index.backup.html'}
texts = []
seen = set()
for name in files:
    if name in skip_files:
        continue
    text = Path(name).read_text(encoding='utf-8')
    for match in re.finditer(r'([А-Яа-яЁё][^"<>{}`\\]{1,240})', text):
        value = match.group(1).strip().strip(' .:;,—–·')
        if not value or len(value) < 2:
            continue
        if any(token in value for token in ('{', '}', '=', '\\', '//', '/*', '*/')):
            continue
        if value in seen:
            continue
        seen.add(value)
        texts.append(value)

Path('C:/Users/user/AppData/Local/Temp/opencode/ru-strings.json').write_text(
    json.dumps(texts, ensure_ascii=False, indent=0), encoding='utf-8'
)
