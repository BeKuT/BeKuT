import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
text = Path('assets/site-i18n-dicts.js').read_text(encoding='utf-8')
raw = text.split('window.__SITE_I18N__ = ', 1)[1].split('\nwindow.__SITE_I18N_META__', 1)[0].strip().rstrip(';')
data = json.loads(raw)

keys = [
    'Внешний вид', 'Цвет и фон на всех страницах сайта', 'Цвет акцента', 'Свой цвет',
    'HEX-код цвета', 'Применить', 'Фон', 'Стандарт', 'Рассвет', 'Ночь', 'Бой',
    'Поле боя', 'Красный', 'Синий', 'Изумрудный', 'Фиолетовый', 'Янтарный', 'Розовый',
    'Бирюзовый', 'Лаймовый', 'Компактная плотность', 'Меньше анимаций',
    'Настройки сохраняются автоматически', 'Сохранено', 'Свой цвет сохранён',
    'Фон сохранён', 'Плотность интерфейса сохранена', 'Анимации настроены',
    'Возвращены настройки сайта по умолчанию', 'Нужен HEX-код вида #ff2d3f',
    'Закрыть', 'Сбросить', 'Настроить цвет и фон'
]
for key in keys:
    missing = [lang for lang in ['en', 'uk', 'de', 'fr', 'es', 'it', 'pl', 'tr', 'zh'] if not data.get(lang, {}).get(key)]
    print(f'{key}: {missing}')
