// ============================================================
// persist.js — простое файловое хранилище для бота
// Данные сохраняются в data/state.json, чтобы не теряться при рестарте.
// ============================================================
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const TMP_FILE = STATE_FILE + '.tmp';

let saveTimer = null;
let dirty = false;

// Сериализатор: Map -> { __type: 'Map', entries }, Set -> { __type: 'Set', values }
export function replacer(key, value) {
    if (value instanceof Map) {
        return { __type: 'Map', entries: Array.from(value.entries()) };
    }
    if (value instanceof Set) {
        return { __type: 'Set', values: Array.from(value.values()) };
    }
    return value;
}

// Десериализатор: возвращает Map/Set обратно
export function revive(_key, value) {
    if (value && typeof value === 'object' && typeof value.__type === 'string') {
        if (value.__type === 'Map' && Array.isArray(value.entries)) return new Map(value.entries);
        if (value.__type === 'Set' && Array.isArray(value.values)) return new Set(value.values);
    }
    return value;
}

// Прочитать состояние с диска (null, если файла нет)
export function loadState() {
    try {
        const raw = fs.readFileSync(STATE_FILE, 'utf8');
        return JSON.parse(raw, revive);
    } catch (err) {
        if (err.code !== 'ENOENT') {
            console.error('⚠️ Failed to read state file:', err.message);
        }
        return null;
    }
}

// Атомарная запись состояния на диск
export function writeState(data) {
    try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(TMP_FILE, JSON.stringify(data, replacer));
        fs.renameSync(TMP_FILE, STATE_FILE);
        return true;
    } catch (err) {
        console.error('❌ Failed to write state file:', err.message);
        return false;
    }
}

// Отложенное сохранение (не чаще раза в 2 секунды) + немедленное при выходе
export function scheduleSave(getData) {
    dirty = true;
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
        saveTimer = null;
        if (!dirty) return;
        dirty = false;
        writeState(getData());
    }, 2000);
    // таймер не должен мешать завершению процесса
    if (saveTimer.unref) saveTimer.unref();
}

// Принудительное сохранение (используется при SIGTERM/SIGINT)
export function flushSave(getData) {
    if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
    }
    dirty = false;
    writeState(getData());
}

// Криптостойкий ID (безопаснее Math.random)
export function generateId(prefix = '') {
    return prefix + crypto.randomBytes(8).toString('hex');
}
