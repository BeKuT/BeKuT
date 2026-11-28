// Node.js ESM обёртка вокруг вендорного браузерного парсера .wrpl (seshb0y/Bots vendor/wtacrp, MIT)
// + загрузка сегментов реплея с CDN War Thunder и быстрое извлечение нужных боту данных.

import { createRequire } from 'module';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseBlk } from './blk.js';
import { loadUnits, isKnownUnit } from './units.js';
import { maybeEnforcePartCacheLimits } from './cache-cleanup.js';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPLAYS_ROOT = process.env.REPLAYS_DIR
    ? path.resolve(process.env.REPLAYS_DIR)
    : path.join(__dirname, '..', 'data', 'replays');
const CHAT_CACHE_DIR = path.join(REPLAYS_ROOT, 'chat-cache');
const PART_CACHE_DIR = path.join(REPLAYS_ROOT, 'parts');
// Сегменты реплея неизменяемы, последний может догружаться. Держим сутки.
const PART_CACHE_TTL_MS = Math.max(1, Number(process.env.REPLAY_PART_CACHE_HOURS) || 24) * 3600 * 1000;

let _ready = null;
let _WRPL = null;
let _I = null;
let _fzstd = null;

async function ensureReady() {
    if (_WRPL) return _WRPL;
    if (_ready) return _ready;
    _ready = (async () => {
        // fzstd нужен глобально для wrpl-parse.js и для лёгкого декодирования потока пакетов
        _fzstd = require('fzstd');
        globalThis.fzstd = _fzstd;
        await import('./wrpl-parse.js');
        _WRPL = globalThis.WRPLParse;
        _I = _WRPL?._internal;
        if (!_WRPL || !_I) throw new Error('wrpl-parse: не удалось инициализировать парсер');
        return _WRPL;
    })();
    return _ready;
}

const CDN_BASE = 'https://wt-game-replays.warthunder.com';
const UA = 'BeKuT-DiscordBot/1.0 (wrpl-parser)';

function toHex16SessionId(sessionId) {
    const s = String(sessionId ?? '').trim();
    if (!s) return null;
    if (/^[0-9a-f]{16}$/i.test(s)) return s.toLowerCase();
    if (/^\d+$/.test(s)) {
        try { return BigInt(s).toString(16).padStart(16, '0'); } catch { return null; }
    }
    return null;
}

function partCacheFile(hexId, idx) {
    return path.join(PART_CACHE_DIR, hexId, `${String(idx).padStart(4, '0')}.wrpl`);
}

function readCachedPart(hexId, idx) {
    const file = partCacheFile(hexId, idx);
    try {
        const stat = fs.statSync(file);
        if (Date.now() - stat.mtimeMs > PART_CACHE_TTL_MS) return null;
        const buf = fs.readFileSync(file);
        return buf.length ? buf : null;
    } catch {
        return null;
    }
}

function writeCachedPart(hexId, idx, buf) {
    try {
        // Перед записью проверяем лимит (400 МБ) и свободное место.
        // Если места мало — удаляем самые старые .wrpl, чтобы не забить volume.
        const cleanup = maybeEnforcePartCacheLimits(REPLAYS_ROOT);
        if (cleanup.removed > 0) {
            console.log(
                `🧹 Очистка кэша .wrpl: удалено ${cleanup.removed} файлов, ` +
                `${(cleanup.bytes / 1024 / 1024).toFixed(1)} МБ (${cleanup.reason || 'ttl'})`
            );
        }
        const file = partCacheFile(hexId, idx);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, buf);
    } catch {
        // кэш не критичен
    }
}

async function downloadSegment(hexId, idx, timeout = 20000) {
    const name = String(idx).padStart(4, '0');
    const url = `${CDN_BASE}/${hexId}/${name}.wrpl`;
    try {
        const resp = await axios.get(url, {
            responseType: 'arraybuffer',
            timeout,
            headers: { 'User-Agent': UA, Accept: '*/*' },
            maxRedirects: 5,
            validateStatus: s => s === 200,
        });
        const buf = Buffer.from(resp.data);
        return buf.length > 0 ? buf : null;
    } catch {
        return null;
    }
}

/**
 * Скачивает одну часть реплея, по возможности из дискового кэша.
 * opts.cache === false — не читать кэш; opts.fresh === true — перекачать.
 * @returns {Promise<Buffer|null>}
 */
export async function downloadPart(sessionId, idx, opts = {}) {
    const hexId = toHex16SessionId(sessionId);
    const index = Number(idx);
    if (!hexId || !Number.isInteger(index) || index < 0) return null;

    if (opts.cache !== false && opts.fresh !== true) {
        const cached = readCachedPart(hexId, index);
        if (cached) return cached;
    }
    const timeout = Number.isFinite(opts.timeout) ? opts.timeout : 20000;
    const buf = await downloadSegment(hexId, index, timeout);
    if (buf) writeCachedPart(hexId, index, buf);
    return buf;
}

/**
 * Скачивает сегменты серверного реплея (0000.wrpl, 0001.wrpl, ...).
 * Если известен partsCount (номер последней части) — качает ровно 0..partsCount
 * и обновляет последнюю часть (она может догружаться). Иначе идёт до первого 404.
 * @returns {Promise<Array<{index:number, buf:Buffer}>>}
 */
export async function downloadReplaySegments(sessionId, opts = {}) {
    const hexId = toHex16SessionId(sessionId);
    if (!hexId) return [];
    const partsCount = Number.isFinite(opts.partsCount) ? Math.max(0, Math.floor(opts.partsCount)) : null;
    const max = partsCount != null
        ? partsCount + 1
        : (Number.isFinite(opts.maxSegments) ? opts.maxSegments : 64);
    const timeout = Number.isFinite(opts.timeout) ? opts.timeout : 20000;
    const windowSize = Number.isFinite(opts.windowSize) ? opts.windowSize : 4;
    const segments = [];
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    const totalParts = partsCount != null ? partsCount + 1 : max;

    for (let base = 0; base < max; base += windowSize) {
        const idxs = [];
        for (let j = 0; j < windowSize && base + j < max; j++) idxs.push(base + j);
        const bufs = await Promise.all(idxs.map(i => downloadPart(sessionId, i, {
            timeout,
            // последняя часть меняется, пока реплей догружается — не берём её из кэша
            fresh: partsCount != null && i === partsCount && opts.freshLast !== false,
        })));
        let stop = false;
        for (let j = 0; j < idxs.length; j++) {
            const buf = bufs[j];
            if (!buf) { stop = true; break; }
            segments.push({ index: idxs[j], buf });
        }
        if (onProgress) {
            try { onProgress({ phase: 'parts', current: segments.length, total: totalParts }); } catch { /* ignore */ }
        }
        if (stop) break;
        if (idxs.length < windowSize) break;
    }
    return segments;
}

function u8(buf) {
    return buf instanceof Uint8Array ? buf : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function asBuffer(d) {
    return Buffer.from(d.buffer, d.byteOffset, d.byteLength);
}

/** Блок результатов лежит в футере .wrpl (смещение по адресу 684). */
export function readResultsFromPart(buf) {
    if (!buf || buf.length < 688) return null;
    try {
        const d = asBuffer(u8(buf));
        const footer = d.readUInt32LE(684);
        if (!footer || footer >= d.length) return null;
        return parseBlk(d.subarray(footer));
    } catch {
        return null;
    }
}

function getSegmentInfo(buf) {
    const d = u8(buf);
    const h = _I.parseReplayHeader(d);
    const info = _I.locatePacketStream(d, h);
    let results = null;
    if (info.resultsOffset && info.resultsOffset < d.length) {
        try {
            results = parseBlk(asBuffer(d.subarray(info.resultsOffset)));
        } catch {
            results = null;
        }
    }
    return { header: h, info, results };
}

function cleanText(s) {
    return String(s || '').replace(/\u0000/g, '').trim();
}

function decodeUtf8(bytes) {
    try { return Buffer.from(bytes).toString('utf8'); } catch { return ''; }
}

function zstdDecompress(input) {
    // В новых реплеях поток пакетов сжат zstd. В Node 22.15+ есть встроенный
    // декодер, на старых Node остаётся fzstd из зависимостей.
    try {
        const zlib = require('zlib');
        if (typeof zlib.zstdDecompressSync === 'function') {
            return Buffer.from(zlib.zstdDecompressSync(input));
        }
    } catch { /* ignore */ }
    if (!_fzstd) _fzstd = require('fzstd');
    return Buffer.from(_fzstd.decompress(input));
}

function decompressPacketStream(d, info) {
    // single zstd frame in modern server replays
    const end = info.resultsOffset || d.length;
    const start = info.zstdFrameOffset;
    if (start == null || start >= end) return null;
    const frame = d.subarray(start, end);
    if (!frame.length) return null;
    try {
        const out = zstdDecompress(frame);
        return out ? u8(out) : null;
    } catch {
        return null;
    }
}

function extractChatFromSegment(buf, meta) {
    const d = u8(buf);
    const info = meta?.info;
    if (!info) return [];
    const payload = decompressPacketStream(d, info);
    if (!payload) return [];

    let packets;
    try { packets = _I.parsePackets(payload); } catch { return []; }

    const out = [];
    for (let i = 0; i < packets.length; i++) {
        const p = packets[i];
        if (p.ptype !== 3) continue;
        const o = p.start + p.hl;
        const pl = payload.subarray(o, p.end);
        if (pl.length < 1) continue;
        try {
            const slen = pl[0];
            const sEnd = Math.min(1 + slen, pl.length);
            const sender = decodeUtf8(pl.subarray(1, sEnd));
            const rest = pl.subarray(sEnd);
            let msg = '';
            if (rest.length) {
                const mlen = rest[0];
                const mEnd = Math.min(1 + mlen, rest.length);
                msg = decodeUtf8(rest.subarray(1, mEnd));
            }
            msg = cleanText(msg);
            if (!msg) continue;
            out.push({
                uid: '', // uid отправителя в ptype3 не передаётся напрямую
                type: 'all',
                sender: cleanText(sender),
                message: msg,
                time: Math.max(0, Math.round(Number(p.ms) || 0)),
            });
        } catch {
            // skip malformed
        }
    }
    return out;
}

/**
 * Быстрый разбор реплея: скачивает сегменты, извлекает чат (лёгкое сканирование ptype3)
 * и финальные results из футера последнего сегмента. Без полного рендера миссии.
 * opts.resultsOnly — скачать только последнюю часть и вернуть заголовок/результаты.
 */
export async function parseReplay(sessionId, opts = {}) {
    await ensureReady();
    const partsCount = Number.isFinite(opts.partsCount) ? Math.max(0, Math.floor(opts.partsCount)) : null;

    let segments = opts.segments;
    if (!segments) {
        if (opts.resultsOnly && partsCount != null) {
            const buf = await downloadPart(sessionId, partsCount, { timeout: opts.timeout, fresh: opts.freshLast !== false });
            segments = buf ? [{ index: partsCount, buf }] : [];
        } else {
            segments = await downloadReplaySegments(sessionId, { ...opts, partsCount });
        }
    }
    if (!segments || !segments.length) {
        return { ok: false, sessionId: String(sessionId || ''), chat: [], players: {}, results: null, segments: [] };
    }

    const segMeta = [];
    let final = null;
    let lastWithResults = null;
    const chat = [];
    const chatSeen = new Set();

    for (const seg of segments) {
        let meta;
        try { meta = getSegmentInfo(seg.buf); } catch { meta = null; }
        const status = meta?.results?.status || null;
        const hasRez = !!meta?.info?.resultsOffset;
        segMeta.push({
            index: seg.index,
            status,
            hasResults: hasRez,
            startTime: meta?.header?.startTime ?? null,
            rezOffset: meta?.info?.resultsOffset ?? null,
        });
        if (hasRez) lastWithResults = { seg, meta };
        if (status === 'success' || status === 'fail' || status === 'left') final = { seg, meta };

        // Лёгкое извлечение чата (без полного парсинга миссии/ECS)
        if (!opts.resultsOnly) {
            try {
                const msgs = extractChatFromSegment(seg.buf, meta);
                for (const m of msgs) {
                    const key = `${m.time}|${m.sender}|${m.message}`;
                    if (chatSeen.has(key)) continue;
                    chatSeen.add(key);
                    // совместимость с форматом wt-api: uid/type/message/time
                    chat.push({ uid: m.uid, type: m.type, message: m.message, time: m.time, sender: m.sender });
                }
            } catch {
                // пропускаем проблемный сегмент
            }
        }
    }

    const pick = final || lastWithResults || { seg: segments[segments.length - 1], meta: null };
    const pickMeta = pick.meta || (() => { try { return getSegmentInfo(pick.seg.buf); } catch { return null; } })();
    const resPlayers = pickMeta?.results?.player || [];

    chat.sort((a, b) => a.time - b.time);

    // players map для кнопки чата: uid неизвестен, но можем дать fallback по sender? не совпадает по ключу.
    // Оставляем пустым объектом как совместимый контракт; имена уже есть в sender (добавим в message context не нужно).
    const players = {};

    return {
        ok: true,
        sessionId: String(sessionId || ''),
        hexSessionId: toHex16SessionId(sessionId),
        header: pickMeta?.header || null,
        results: pickMeta?.results || null,
        resultPlayers: Array.isArray(resPlayers) ? resPlayers : [],
        chat,
        players,
        segments: segMeta,
    };
}

// ============================================================
// Техника, на которой игрок реально выехал: запись о спавне в потоке событий.
// В записи спавна рядом идут имя техники и слот миссии: "\tf_2a_adtw\rt1_player08_0\acustom0...".
//
// Раньше номер слота (01..16) считали позицией игрока в списке userId,
// отсортированном как строки. Это неверно: слот — это точка спавна, а не игрок,
// к тому же у ботов/ИИ-техники те же имена слотов. Теперь владельца слота
// берём из ECS-сущности player_unit: в её блоке лежит индекс строки playerId
// (тот же, что в таблице 0xF02D). Он и даёт точный userId.
// ============================================================
const HEADER_SIZE = 1234;
const FOOTER_OFFSET_POS = 684;
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const SPAWN_SLOT_RE = /(t[12]_player\d\d_0)(?![_\d])/;
const SPAWN_UNIT_TOKEN_RE = /([A-Za-z0-9_./-]{3,80})[\r\n]$/;

function packetStream(buf) {
    const end = buf.readUInt32LE(FOOTER_OFFSET_POS) || buf.length;
    const z = buf.indexOf(ZSTD_MAGIC, HEADER_SIZE);
    // Новые реплеи — zstd, старые — zlib сразу после блока настроек.
    if (z >= 0 && z < end) return zstdDecompress(buf.subarray(z, end));
    return require('zlib').inflateSync(buf.subarray(HEADER_SIZE, end));
}

function spawnSlotPlayerIndex(creation) {
    const off = creation.vstart + 119;
    if (off + 4 > creation.block.length) return null;
    const value = creation.block[off]
        | (creation.block[off + 1] << 8)
        | (creation.block[off + 2] << 16)
        | (creation.block[off + 3] << 24);
    return value >= 0 && value < 256 ? value : null;
}

function spawnUnitFromCreation(creation, slotName) {
    const ascii = Buffer.from(creation.block).toString('latin1');
    const slotAt = ascii.indexOf(slotName);
    if (slotAt < 0) return null;
    const m = SPAWN_UNIT_TOKEN_RE.exec(ascii.slice(0, slotAt));
    if (!m) return null;
    const raw = m[1].replace(/^(?:tankModels|ships|aircraft|structures)\//i, '');
    if (!raw || raw === 'dummy_plane') return null;
    return isKnownUnit(raw) ? raw : null;
}

/**
 * userId -> id техники первого спавна. Качает части по очереди, пока не найдёт всех.
 * @param {string|number} sessionId
 * @param {number} partsCount
 * @param {string[]} userIds
 * @param {{ unitsByUid?: Map<string, Set<string>>, parts?: Buffer[] }} [options]
 *        unitsByUid — известные сетапы игроков (из craft_info), чтобы не
 *        приписать игроку ИИ-технику с тем же слотом; parts — готовые
 *        сегменты (для локальных тестов, без повторного скачивания).
 * @returns {Promise<Map<string,string>>}
 */
export async function findSpawns(sessionId, partsCount, userIds, options = {}) {
    await ensureReady();
    await loadUnits();
    const requested = [...new Set((userIds || []).map(String).filter(Boolean))];
    const result = new Map();
    const last = Number.isFinite(partsCount) ? Math.max(0, Math.floor(partsCount)) : null;
    if (!requested.length || last == null) return result;

    const unitsByUid = options.unitsByUid instanceof Map ? options.unitsByUid : null;
    const localParts = Array.isArray(options.parts) ? options.parts : null;
    const requestedSet = new Set(requested);
    const slotToUid = new Map();   // t1_player08_0 -> userId
    const slotUnits = new Map();   // t1_player08_0 -> [{ unit, tick }]

    const resolve = () => {
        for (const [slot, uid] of slotToUid) {
            if (result.has(uid) || !requestedSet.has(uid)) continue;
            const list = slotUnits.get(slot);
            if (!list || !list.length) continue;
            const allowed = unitsByUid?.get(uid);
            let pick = null;
            if (allowed && allowed.size) {
                // В одном слоте за бой успевают постоять и ИИ-цели, и игрок.
                // Берём только ту машину, которая реально есть в сетапе игрока.
                pick = list.find(item => allowed.has(item.unit)) || null;
            } else {
                pick = list[0];
            }
            if (pick) result.set(uid, pick.unit);
        }
    };

    for (let part = 0; part <= last && result.size < requested.length; part++) {
        const buf = localParts ? localParts[part] : await downloadPart(sessionId, part);
        if (!buf) continue;

        let payload;
        try {
            payload = packetStream(buf);
        } catch {
            continue; // часть без потока пакетов
        }
        if (!payload || !payload.length) continue;
        const text = Buffer.from(payload).toString('latin1');
        if (!/t[12]_player\d\d_0/.test(text)) continue;

        let packets;
        let slotPlayers;
        let ecs;
        try {
            packets = _I.parsePackets(payload);
            slotPlayers = _I.parseSlotPlayers(payload, packets).players || {};
            ecs = new _I.EcsParser();
            for (const p of packets) {
                if (p.ptype !== 6) continue;
                ecs.parsePacket(payload.subarray(p.start + p.hl, p.end), p.ms * 256000);
            }
        } catch {
            continue;
        }

        for (const creation of ecs.creations) {
            const ascii = Buffer.from(creation.block).toString('latin1');
            const sm = SPAWN_SLOT_RE.exec(ascii);
            if (!sm) continue;
            const slot = sm[1];

            // player_unit-заглушка: dummy_plane + слот. Индекс строки playerId
            // лежит по тому же смещению, что использует buildUidMap в парсере.
            if (ascii.includes('dummy_plane') && !slotToUid.has(slot)) {
                const idx = spawnSlotPlayerIndex(creation);
                const row = idx === null ? null : slotPlayers[idx];
                if (row && row.playerId !== undefined && row.playerId !== null
                    && (row.team === 1 || row.team === 2)) {
                    slotToUid.set(slot, String(row.playerId));
                }
            }

            const unit = spawnUnitFromCreation(creation, slot);
            if (unit) {
                if (!slotUnits.has(slot)) slotUnits.set(slot, []);
                slotUnits.get(slot).push({ unit, tick: Number(creation.tick) || 0 });
            }
        }

        for (const list of slotUnits.values()) {
            if (list.length > 1) list.sort((a, b) => a.tick - b.tick);
        }
        resolve();
    }

    return result;
}

function readChatCache(id) {
    try {
        const p = path.join(CHAT_CACHE_DIR, `${id}.json`);
        if (!fs.existsSync(p)) return null;
        const data = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (!data || !Array.isArray(data.chat)) return null;
        return { sessionId: id, chat: data.chat, players: data.players || {}, source: 'wrpl-cache' };
    } catch {
        return null;
    }
}

function writeChatCache(id, chat, players) {
    try {
        fs.mkdirSync(CHAT_CACHE_DIR, { recursive: true });
        const p = path.join(CHAT_CACHE_DIR, `${id}.json`);
        fs.writeFileSync(p, JSON.stringify({ chat: chat || [], players: players || {}, ts: Date.now() }), 'utf8');
    } catch {
        // кэш не критичен
    }
}

/**
 * Совместимо с wt-api.fetchReplayChat: { sessionId, chat, players }
 */
export async function fetchReplayChat(sessionId, options = {}) {
    const id = String(sessionId ?? '').trim();
    const empty = { sessionId: id, chat: [], players: {}, source: 'wrpl' };
    if (!id) return empty;

    if (!options.skipCache) {
        const cached = readChatCache(id);
        if (cached) return cached;
    }

    try {
        const parsed = await parseReplay(id, options);
        if (!parsed.ok) return { ...empty, error: 'no-segments' };
        const result = {
            sessionId: id,
            chat: parsed.chat || [],
            players: parsed.players || {},
            source: 'wrpl',
            results: parsed.results || null,
        };
        if (!options.skipCache) writeChatCache(id, result.chat, result.players);
        return result;
    } catch (e) {
        return { ...empty, error: e?.message || String(e) };
    }
}

/**
 * Полный разбор боя: скачивает все сегменты .wrpl, склеивает их
 * распакованные packet-stream'ы и один раз прогоняет парсер. Это важно для
 * наземной техники: её координаты delta-кодированы, и при разборе сегментов
 * по отдельности история дельт теряется.
 *
 * @param {string|number} sessionId
 * @param {object} [opts]
 * @param {number} [opts.partsCount] последний индекс сегмента (0..partsCount)
 * @param {number} [opts.timeout]
 * @returns {Promise<{ok:boolean, mission:object|null, parts:number, header:object|null, error?:string}>}
 */
export async function parseFullReplay(sessionId, opts = {}) {
    await ensureReady();
    const partsCount = opts.partsCount == null || opts.partsCount === ''
        ? null
        : (Number.isFinite(Number(opts.partsCount)) ? Math.max(0, Math.floor(Number(opts.partsCount))) : null);

    let segments = Array.isArray(opts.segments) ? opts.segments : null;
    if (!segments) {
        segments = await downloadReplaySegments(sessionId, {
            ...opts,
            partsCount,
            maxSegments: opts.maxSegments || 64,
        });
    }
    if (!segments.length) {
        return { ok: false, mission: null, parts: 0, header: null, error: 'no-segments' };
    }

    const payloads = [];
    let representative = null;
    let resultsBuffer = null;
    let header = null;

    for (const seg of segments) {
        let meta = null;
        try { meta = getSegmentInfo(seg.buf); } catch { meta = null; }
        if (!meta?.info || meta.info.zstdFrameOffset == null) continue;

        const d = u8(seg.buf);
        let payload = null;
        try { payload = decompressPacketStream(d, meta.info); } catch { payload = null; }
        if (payload && payload.length) {
            payloads.push(Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength));
            if (!representative) representative = { seg, meta };
        }
        if (!resultsBuffer && meta.info.resultsOffset) {
            try { resultsBuffer = Buffer.from(d.subarray(meta.info.resultsOffset)); } catch { resultsBuffer = null; }
        }
        if (!header) header = meta.header || null;
    }

    if (!representative || !payloads.length) {
        return { ok: false, mission: null, parts: segments.length, header, error: 'no-packets' };
    }

    const packetPayload = payloads.length === 1 ? payloads[0] : Buffer.concat(payloads);
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
    if (onProgress && typeof _WRPL.progress === 'function') {
        _WRPL.progress(p => {
            try { onProgress({ phase: p.phase || 'parse', percent: p.pct, note: p.note || '' }); } catch { /* ignore */ }
        });
    }
    let mission;
    try {
        mission = await _WRPL.parse(representative.seg.buf, {
            force: 'main',
            packetPayload,
            resultsBuffer: resultsBuffer || undefined,
            debug: opts.debug,
            yieldEvery: opts.yieldEvery,
        });
    } finally {
        if (onProgress && typeof _WRPL.progress === 'function') _WRPL.progress(null);
    }

    return {
        ok: true,
        mission,
        parts: segments.length,
        header: mission?.meta?.replayHeader || header,
        packetBytes: packetPayload.length,
    };
}

export { toHex16SessionId };
