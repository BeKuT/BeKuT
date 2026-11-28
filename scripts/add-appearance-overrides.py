import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
path = Path(__file__).resolve().parent / 'i18n-overrides.json'
data = json.loads(path.read_text(encoding='utf-8'))

values = {
    'Внешний вид': {
        'en': 'Appearance', 'uk': 'Зовнішній вигляд', 'de': 'Erscheinungsbild',
        'fr': 'Apparence', 'es': 'Apariencia', 'it': 'Aspetto', 'pl': 'Wygląd',
        'tr': 'Görünüm', 'zh': '外观'
    },
    'Цвет и фон на всех страницах сайта': {
        'en': 'Color and background across the whole site',
        'uk': 'Колір і фон на всіх сторінках сайту',
        'de': 'Farbe und Hintergrund auf der gesamten Website',
        "fr": 'Couleur et arrière-plan sur tout le site',
        'es': 'Color y fondo en todo el sitio',
        'it': 'Colore e sfondo su tutto il sito',
        'pl': 'Kolor i tło na całej stronie',
        'tr': 'Sitenin tamamında renk ve arka plan',
        'zh': '全站颜色和背景'
    },
    'Цвет акцента': {
        'en': 'Accent color', 'uk': 'Акцентний колір', 'de': 'Akzentfarbe',
        'fr': "Couleur d'accentuation", 'es': 'Color de acento',
        'it': 'Colore di accento', 'pl': 'Kolor akcentu', 'tr': 'Vurgu rengi',
        'zh': '强调色'
    },
    'Применить': {
        'en': 'Apply', 'uk': 'Застосувати', 'de': 'Anwenden', 'fr': 'Appliquer',
        'es': 'Aplicar', 'it': 'Applica', 'pl': 'Zastosuj', 'tr': 'Uygula',
        'zh': '应用'
    },
    'Розовый': {
        'en': 'Pink', 'uk': 'Рожевий', 'de': 'Rosa', 'fr': 'Rose', 'es': 'Rosa',
        'it': 'Rosa', 'pl': 'Różowy', 'tr': 'Pembe', 'zh': '粉色'
    },
    'Бирюзовый': {
        'en': 'Cyan', 'uk': 'Бірюзовий', 'de': 'Türkis', 'fr': 'Turquoise',
        'es': 'Turquesa', 'it': 'Turchese', 'pl': 'Turkusowy', 'tr': 'Turkuaz',
        'zh': '青色'
    },
    'Лаймовый': {
        'en': 'Lime', 'uk': 'Лаймовий', 'de': 'Limette', 'fr': 'Citron vert',
        'es': 'Lima', 'it': 'Lime', 'pl': 'Limonkowy', 'tr': 'Lim yeşili',
        'zh': '青柠色'
    },
    'Компактная плотность': {
        'en': 'Compact density', 'uk': 'Компактна щільність',
        'de': 'Kompakte Dichte', 'fr': 'Densité compacte',
        'es': 'Densidad compacta', 'it': 'Densità compatta',
        'pl': 'Gęstość kompaktowa', 'tr': 'Kompakt yoğunluk', 'zh': '紧凑密度'
    },
    'Настройки сохраняются автоматически': {
        'en': 'Settings are saved automatically',
        'uk': 'Налаштування зберігаються автоматично',
        'de': 'Einstellungen werden automatisch gespeichert',
        'fr': 'Les réglages sont enregistrés automatiquement',
        'es': 'Los ajustes se guardan automáticamente',
        'it': 'Le impostazioni vengono salvate automaticamente',
        'pl': 'Ustawienia zapisują się automatycznie',
        'tr': 'Ayarlar otomatik olarak kaydedilir',
        'zh': '设置自动保存'
    },
    'Сохранено': {
        'en': 'Saved', 'uk': 'Збережено', 'de': 'Gespeichert',
        'fr': 'Enregistré', 'es': 'Guardado', 'it': 'Salvato', 'pl': 'Zapisano',
        'tr': 'Kaydedildi', 'zh': '已保存'
    },
    'Свой цвет сохранён': {
        'en': 'Custom color saved', 'uk': 'Свій колір збережено',
        'de': 'Eigene Farbe gespeichert',
        'fr': 'Couleur personnalisée enregistrée',
        'es': 'Color personalizado guardado',
        'it': 'Colore personalizzato salvato',
        'pl': 'Własny kolor zapisany', 'tr': 'Özel renk kaydedildi',
        'zh': '自定义颜色已保存'
    },
    'Фон сохранён': {
        'en': 'Background saved', 'uk': 'Фон збережено',
        'de': 'Hintergrund gespeichert',
        'fr': 'Arrière-plan enregistré', 'es': 'Fondo guardado',
        'it': 'Sfondo salvato', 'pl': 'Tło zapisane', 'tr': 'Arka plan kaydedildi',
        'zh': '背景已保存'
    },
    'Плотность интерфейса сохранена': {
        'en': 'Interface density saved', 'uk': 'Щільність інтерфейсу збережено',
        'de': 'Oberflächendichte gespeichert',
        'fr': "Densité de l'interface enregistrée",
        'es': 'Densidad de la interfaz guardada',
        'it': "Densità dell'interfaccia salvata",
        'pl': 'Gęstość interfejsu zapisana',
        'tr': 'Arayüz yoğunluğu kaydedildi', 'zh': '界面密度已保存'
    },
    'Анимации настроены': {
        'en': 'Motion settings saved', 'uk': 'Анімації налаштовано',
        'de': 'Animationen eingestellt', 'fr': 'Animations configurées',
        'es': 'Animaciones configuradas', 'it': 'Animazioni configurate',
        'pl': 'Animacje ustawione', 'tr': 'Animasyonlar ayarlandı',
        'zh': '动画设置已保存'
    },
    'Возвращены настройки сайта по умолчанию': {
        'en': 'Site settings restored to default',
        'uk': 'Налаштування сайту скинуто до стандартних',
        'de': 'Website-Einstellungen auf Standard zurückgesetzt',
        'fr': 'Paramètres du site rétablis par défaut',
        'es': 'Ajustes del sitio restaurados',
        'it': 'Impostazioni del sito ripristinate',
        'pl': 'Przywrócono domyślne ustawienia strony',
        'tr': 'Site ayarları varsayılanlara döndü',
        'zh': '网站设置已恢复默认'
    },
    'Нужен HEX-код вида #ff2d3f': {
        'en': 'Enter a HEX code such as #ff2d3f',
        'uk': 'Потрібен HEX-код виду #ff2d3f',
        'de': 'HEX-Code wie #ff2d3f erforderlich',
        'fr': 'Entrez un code HEX comme #ff2d3f',
        'es': 'Introduce un código HEX como #ff2d3f',
        'it': 'Inserisci un codice HEX come #ff2d3f',
        'pl': 'Podaj kod HEX, np. #ff2d3f',
        'tr': '#ff2d3f gibi bir HEX kodu girin',
        'zh': '请输入类似 #ff2d3f 的 HEX 颜色代码'
    },
    'Фон': {'uk': 'Тло'},
    'Стандарт': {'uk': 'Стандарт'}
}

for key, per_lang in values.items():
    for lang, text in per_lang.items():
        data.setdefault(lang, {})[key] = text

path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
print('ok')
