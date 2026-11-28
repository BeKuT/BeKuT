// ============================================================
// replay-map-bg.js — фоны «вид с лица спектора» для карты боя.
// Лежат в assets/bg/maps/<slug>.jpg; имя карты приводим к slug
// (нижний регистр, без сезонных уточнений, транслит в ASCII).
// Это только официальные пейзажные кадры локаций. Тактические
// карты (с маршрутами или без) фоном не подставляем: на карточке
// они выглядят как чужой разъезд. Если фото нет — нейтральный фон.
// ============================================================
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { REPLAY_MAP_NAMES_RU } from './replay-image.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const BG_DIR = path.join(ROOT, 'assets', 'bg', 'maps');

const TRANSLIT = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
    й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
    у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
    э: 'e', ю: 'yu', я: 'ya',
};

export function replayMapSlug(name) {
    const base = String(name || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/\([^)]*\)/g, ' ')
        .trim();
    const translit = [...base].map(ch => TRANSLIT[ch] ?? ch).join('');
    return translit
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

// Английские названия карт → slug русских файлов
const EN_SLUG_TO_RU_SLUG = new Map();
for (const [en, ru] of Object.entries(REPLAY_MAP_NAMES_RU)) {
    EN_SLUG_TO_RU_SLUG.set(replayMapSlug(en), replayMapSlug(ru));
}

const EXTRA_ALIASES = {
    // сезонные варианты используют тот же фон
    'северск 13 зима': 'seversk-13',
    'арденны зима': 'ardenny',
    // Валлония — прежнее название карты «Арденны» (Ardennes #2 в игре).
    'валлония': 'ardenny',
    'wallonia': 'ardenny',
    // Крымск — это карта «Кубань», пейзаж лежит под её слагом.
    'крымск': 'kuban',
    'krymsk': 'kuban',
    // русские названия, которые не проходят через EN→RU таблицу
    // (в реплеях встречается «Солнечный город», а не «Сан-Сити»)
    'солнечный город': 'san-siti',
    'сан-сити': 'san-siti',
    'польша': 'polsha',
    'моздок': 'mozdok',
    'ближний восток': 'blizhniy-vostok',
    'карпаты': 'karpaty',
    // Космодром (англ. Spaceport) — пейзажный кадр из официального анонса
    'космодром': 'kosmodrom',
    'космопорт': 'kosmodrom',
};

const cache = new Map(); // "mapName" -> Buffer | null

function slugCandidates(name) {
    const raw = String(name || '').trim();
    if (!raw) return [];
    const out = new Set();
    const add = (v) => {
        const slug = replayMapSlug(v);
        if (slug) out.add(slug);
    };

    add(raw);
    add(raw.replace(/\([^)]*\)/g, ' '));

    const base = replayMapSlug(raw);
    if (EN_SLUG_TO_RU_SLUG.has(base)) add(EN_SLUG_TO_RU_SLUG.get(base));

    const plain = raw.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    for (const [key, slug] of Object.entries(EXTRA_ALIASES)) {
        if (plain === key || plain.startsWith(key)) out.add(slug);
    }

    return [...out];
}

export async function getReplayMapBackground(mapName) {
    const key = String(mapName || '').trim().toLowerCase();
    if (!key) return null;
    if (cache.has(key)) return cache.get(key);

    let buffer = null;
    for (const slug of slugCandidates(mapName)) {
        for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
            try {
                buffer = await fs.readFile(path.join(BG_DIR, slug + '.' + ext));
                break;
            } catch { /* нет такого файла — пробуем дальше */ }
        }
        if (buffer) break;
    }

    cache.set(key, buffer);
    return buffer;
}
