// Очистка дискового кэша скачанных .wrpl-сегментов.
// Используется и парсером (wrpl/index.js), и wt-api.js, чтобы правила были одинаковыми:
//   - держим кэш до REPLAY_PART_CACHE_MAX_MB (по умолчанию 150 МБ);
//   - файлы старше REPLAY_PART_CACHE_HOURS удаляем по TTL;
//   - если на диске осталось меньше REPLAY_MIN_FREE_MB, удаляем самые старые файлы,
//     даже если они ещё свежие, пока не станет достаточно места.
//
// 150 МБ — безопасный дефолт для Railway Free: там volume всего 500 МБ.
// Сегменты всегда можно скачать заново с CDN, поэтому большой кэш не нужен.

import fs from 'fs';
import path from 'path';

const MAX_BYTES = Math.max(50, Number(process.env.REPLAY_PART_CACHE_MAX_MB) || 150) * 1024 * 1024;
const TTL_MS = Math.max(1, Number(process.env.REPLAY_PART_CACHE_HOURS) || 12) * 3600 * 1000;
const MIN_FREE_BYTES = Math.max(16, Number(process.env.REPLAY_MIN_FREE_MB) || 96) * 1024 * 1024;
const CHECK_INTERVAL_MS = 60 * 1000;

let lastCheckAt = 0;
let lastResult = { removed: 0, bytes: 0, reason: null };

function getFreeBytes(dir) {
    try {
        if (typeof fs.statfsSync !== 'function') return null;
        const st = fs.statfsSync(dir);
        const free = st.bavail * st.bsize;
        return Number.isFinite(free) ? free : null;
    } catch {
        return null;
    }
}

function unlink(file) {
    try {
        fs.unlinkSync(file);
        return true;
    } catch {
        return false;
    }
}

function collectPartFiles(root, now) {
    let dirs;
    try {
        dirs = fs.readdirSync(root, { withFileTypes: true });
    } catch {
        return [];
    }
    const files = [];
    for (const dirEntry of dirs) {
        if (!dirEntry.isDirectory()) continue;
        const dir = path.join(root, dirEntry.name);
        let names;
        try {
            names = fs.readdirSync(dir);
        } catch {
            continue;
        }
        for (const name of names) {
            if (!name.endsWith('.wrpl')) continue;
            const file = path.join(dir, name);
            try {
                const st = fs.statSync(file);
                files.push({
                    file,
                    size: st.size,
                    mtimeMs: st.mtimeMs,
                    age: now - st.mtimeMs,
                });
            } catch {
                /* файл уже удалён */
            }
        }
    }
    return files;
}

function removeEmptyDirs(root) {
    let dirs;
    try {
        dirs = fs.readdirSync(root, { withFileTypes: true });
    } catch {
        return;
    }
    for (const dirEntry of dirs) {
        if (!dirEntry.isDirectory()) continue;
        const dir = path.join(root, dirEntry.name);
        try {
            if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
        } catch {
            /* каталог занят или уже удалён */
        }
    }
}

/**
 * Полная проверка кэша. Возвращает { removed, bytes, reason }.
 * reason: 'ttl' | 'limit' | 'low-space' | null.
 */
export function enforcePartCacheLimits(replaysRoot, options = {}) {
    const root = path.join(replaysRoot, 'parts');
    const now = Date.now();
    const free = options.freeBytes !== undefined
        ? options.freeBytes
        : getFreeBytes(replaysRoot);
    const files = collectPartFiles(root, now);

    let removed = 0;
    let bytes = 0;
    let reason = null;

    // 1) TTL: старые сегменты удаляем всегда (как и раньше).
    const kept = [];
    for (const file of files) {
        if (file.age > TTL_MS && unlink(file.file)) {
            removed += 1;
            bytes += file.size;
            reason = 'ttl';
        } else {
            kept.push(file);
        }
    }

    let total = kept.reduce((sum, file) => sum + file.size, 0);

    // 2) Жёсткий лимит размера кэша (150 МБ по умолчанию).
    if (total > MAX_BYTES) {
        reason = 'limit';
        kept.sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const file of kept) {
            if (total <= MAX_BYTES) break;
            if (unlink(file.file)) {
                removed += 1;
                bytes += file.size;
                total -= file.size;
            }
        }
    }

    // 3) Мало свободного места: удаляем самые старые файлы, даже если они свежие.
    if (free !== null && free < MIN_FREE_BYTES && kept.length) {
        // bytes уже освободили на шагах 1–2 — учитываем это, чтобы не удалять лишнего.
        let need = MIN_FREE_BYTES - free - bytes;
        if (need > 0) reason = 'low-space';
        const oldestFirst = kept
            .filter(file => fs.existsSync(file.file))
            .sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const file of oldestFirst) {
            if (need <= 0) break;
            if (unlink(file.file)) {
                removed += 1;
                bytes += file.size;
                need -= file.size;
            }
        }
    }

    if (removed > 0) removeEmptyDirs(root);
    lastResult = { removed, bytes, reason };
    return lastResult;
}

/**
 * Лёгкая проверка перед записью нового сегмента: раз в минуту или сразу,
 * если свободного места критично мало.
 */
export function maybeEnforcePartCacheLimits(replaysRoot) {
    const free = getFreeBytes(replaysRoot);
    const lowSpace = free !== null && free < MIN_FREE_BYTES;
    const now = Date.now();
    if (!lowSpace && now - lastCheckAt < CHECK_INTERVAL_MS) {
        return { ...lastResult, skipped: true };
    }
    lastCheckAt = now;
    return enforcePartCacheLimits(replaysRoot, { freeBytes: free });
}

export function getPartCacheLimits() {
    return { maxBytes: MAX_BYTES, ttlMs: TTL_MS, minFreeBytes: MIN_FREE_BYTES };
}
