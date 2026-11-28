import json
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8')
path = Path(__file__).resolve().parent / 'i18n-overrides.json'
data = json.loads(path.read_text(encoding='utf-8'))

values = {
    'Набор': {
        'en': 'Recruitment', 'uk': 'Набір', 'de': 'Rekrutierung',
        'fr': 'Recrutement', 'es': 'Reclutamiento', 'it': 'Reclutamento',
        'pl': 'Rekrutacja', 'tr': 'Alım', 'zh': '招募'
    },
    'Полки в сезоне': {
        'en': 'Squadrons this season', 'uk': 'Полки в сезоні',
        'de': 'Regimenter in der Saison', 'fr': 'Régiments de la saison',
        'es': 'Regimientos de la temporada', 'it': 'Reggimenti della stagione',
        'pl': 'Pułki w sezonie', 'tr': 'Sezonun alayları', 'zh': '本赛季联队'
    },
    'очков ПБ': {
        'en': 'squadron points', 'uk': 'очок ПБ', 'de': 'Staffelpunkte',
        'fr': "points d'escadrille", 'es': 'puntos de escuadrón',
        'it': 'punti squadriglia', 'pl': 'punkty eskadry',
        'tr': 'filo puanı', 'zh': '中队战积分'
    },
    'боёв за сезон': {
        'en': 'battles this season', 'uk': 'боїв за сезон',
        'de': 'Gefechte in der Saison', 'fr': 'batailles de la saison',
        'es': 'batallas de la temporada', 'it': 'battaglie della stagione',
        'pl': 'bitwy w sezonie', 'tr': 'sezon savaşları', 'zh': '本赛季战斗'
    },
    'побед': {
        'en': 'wins', 'uk': 'перемог', 'de': 'Siege', 'fr': 'victoires',
        'es': 'victorias', 'it': 'vittorie', 'pl': 'zwycięstw',
        'tr': 'galibiyet', 'zh': '胜场'
    },
    'сбор': {
        'en': 'gathering', 'uk': 'збір', 'de': 'Treffen',
        'fr': 'rassemblement', 'es': 'reunión', 'it': 'raduno',
        'pl': 'zbiórka', 'tr': 'toplanma', 'zh': '集合'
    },
    'осталось': {
        'en': 'remaining', 'uk': 'залишилось', 'de': 'verbleibend',
        'fr': 'reste', 'es': 'quedan', 'it': 'rimangono', 'pl': 'zostało',
        'tr': 'kaldı', 'zh': '剩余'
    }
}

for key, per_lang in values.items():
    for lang, text in per_lang.items():
        data.setdefault(lang, {})[key] = text

path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
print('ok')
