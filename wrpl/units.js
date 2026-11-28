// Справочник техники War Thunder: внутреннее имя (f_2a_adtw) -> название и класс.
// Источник: датамайн игры gszabi99/War-Thunder-Datamine (units.csv + unittags.blkx),
// как в seshb0y/Bots. Кэш на диск на неделю; при недоступности — встроенный seed.

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import axios from 'axios';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATAMINE = 'https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/master';
const CACHE_PATH = process.env.WT_UNITS_CACHE || path.join(process.cwd(), 'data', 'wt-units.json');
const SEED_PATH = path.join(__dirname, 'units-seed.json');
const CACHE_TTL_MS = 7 * 24 * 3600 * 1000;

export const CLASS_ORDER = ['H', 'F', 'B', 'AA', 'G'];

let units = null;
let loading = null;

function classify(t) {
    const tags = t?.tags ?? {};
    if (t?.type === 'helicopter') return 'H';
    if (t?.type === 'aircraft') return 'type_fighter' in tags ? 'F' : 'B';
    return 'type_spaa' in tags ? 'AA' : 'G';
}

// Некоторые строки датамайна содержат «␗» (U+2417) и ромбики «◊» —
// на карточке они выглядят как артефакты. Чистим их из названий.
function cleanUnitName(name) {
    return String(name || '')
        .replace(/[\u0000-\u001f\u2400-\u243f\u25c7\u25ca\ue000-\uf8ff]/g, '')
        .trim();
}

function parseCsvNames(csv) {
    const names = {};
    for (const m of String(csv || '').matchAll(/^"([^"]+)_shop";"((?:[^"]|"")*)"/gm)) {
        names[m[1]] = cleanUnitName(m[2].replace(/""/g, '"'));
    }
    return names;
}

async function downloadUnits() {
    const [csv, tags] = await Promise.all([
        axios.get(`${DATAMINE}/lang.vromfs.bin_u/lang/units.csv`, { responseType: 'text', timeout: 180000 }),
        axios.get(`${DATAMINE}/char.vromfs.bin_u/config/unittags.blkx`, { timeout: 180000 }),
    ]);
    const names = parseCsvNames(csv.data);
    const result = {};
    for (const [id, t] of Object.entries(tags.data || {})) {
        result[id] = { name: names[id] ?? id, cls: classify(t) };
    }
    for (const [id, name] of Object.entries(names)) {
        if (!result[id]) result[id] = { name, cls: 'G' };
    }
    return result;
}

async function readJson(file) {
    try {
        return JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
        return null;
    }
}

async function writeCache(data) {
    try {
        await fs.mkdir(path.dirname(CACHE_PATH), { recursive: true });
        await fs.writeFile(CACHE_PATH, JSON.stringify(data), 'utf8');
    } catch {
        // кэш не критичен
    }
}

export async function loadUnits() {
    if (units) return units;
    if (loading) return loading;
    loading = (async () => {
        // 1. Свежий кэш
        const cached = await readJson(CACHE_PATH);
        if (cached && typeof cached === 'object' && Object.keys(cached).length) {
            try {
                const stat = await fs.stat(CACHE_PATH);
                if (Date.now() - stat.mtimeMs < CACHE_TTL_MS) {
                    units = cached;
                    return units;
                }
            } catch { /* ignore */ }
        }
        // 2. Скачиваем датамайн
        try {
            units = await downloadUnits();
            await writeCache(units);
            return units;
        } catch (e) {
            console.warn('⚠️ Справочник техники (датамайн) недоступен:', e?.message || e);
        }
        // 3. Старый кэш (даже просроченный)
        if (cached && typeof cached === 'object' && Object.keys(cached).length) {
            units = cached;
            return units;
        }
        // 4. Встроенный seed
        const seed = await readJson(SEED_PATH);
        units = seed && typeof seed === 'object' ? seed : {};
        return units;
    })().finally(() => { loading = null; });
    return loading;
}

export function unitInfo(id) {
    const key = String(id || '').trim();
    if (!key) return { name: '', cls: 'G' };
    const info = units?.[key];
    if (!info) return { name: key, cls: 'G' };
    const name = cleanUnitName(info.name) || key;
    return name === info.name ? info : { ...info, name };
}

export function isKnownUnit(id) {
    return Boolean(units && units[String(id || '')]);
}

export function unitClassType(cls) {
    switch (cls) {
        case 'H': return { unitType: 'helicopter', unitClass: 'helicopter' };
        case 'F': return { unitType: 'aircraft', unitClass: 'fighter' };
        case 'B': return { unitType: 'aircraft', unitClass: 'bomber' };
        case 'AA': return { unitType: 'tank', unitClass: 'spaa' };
        default: return { unitType: 'tank', unitClass: 'tank' };
    }
}
