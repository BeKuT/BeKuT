// ============================================================
// wt-api.js — парсер сайта pawjob.us (Spectra) и WTApi
// Используется для команды /поиск полк и /полк
// Источник: https://sre.pawjob.us/api/ и https://wtapi.dev
// ============================================================
import axios from 'axios';
import { decompress as zstdDecompress } from 'fzstd';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { fetchReplayChat as fetchReplayChatFromWrpl } from './wrpl/index.js';
import { enforcePartCacheLimits } from './wrpl/cache-cleanup.js';
import { parseReplayToGame } from './wrpl/replay-game.js';
import { listClanBattles, fetchClanInfoByName, findClanByTag, clanKey as siteClanKey, stripTagDecor as stripTagDecorSite, resolveClanProfileByTag, clanRatingFromMembers } from './wrpl/site.js';

const PAWJOB_BASE = 'https://sre.pawjob.us';
const WTAPI_BASE = 'https://wtapi.dev';
const WTAPI_RENDER_BASE = 'https://render.wtapi.dev';
// Ключ WTApi (передан пользователем). Можно переопределить через env WTAPI_KEY.
const WTAPI_KEY = process.env.WTAPI_KEY || '4b754bb6-e50e-49f4-98f5-9dc66e3539ea';
// Cloudflare clearance cookie для обхода защиты WTApi
const WTAPI_CF_CLEARANCE = process.env.WTAPI_CF_CLEARANCE || 'CjKoxguqbhNQgCaATFops1--amwGr2RIQyDMaDL-dbOFiMDzNetX-ZVChz8M2Ocvtn7nXIplFCtev4QIb1sns-UFQN6o0jCZ9lo7-7utMLYcBHZmp0uQuMji5oOWTDbRLf-yGoaXDwGmDcaQoq0BpSF6g3d-XFl8DXwKEvYc5zJ9VsfNxttP80sQlg0G541KvdD2RKKnMOk7DnfAcPPRaNQd-TK10dkF0T57nIMYxmeoyaLTaaiBx9YjG3eYDs2fZPH3lVDUZq8gCoYhLfAi7GXSJ7BAy7ueC2Plzp_Zy8y86byYck18kHpKoJQ4UObg4dj8A-eBrAbcUUkGYdQA-jpGkXZ_AJgWHDCsuZ3RcQt1blGX827iYUSfxKLOglO6bpAczDMvTLXEtiWq3xzKCzY6wYr9MDfBTSprop8rGpBO9u1saYCx-QGbzCyg5BXbkOMU';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Куки из авторизованной сессии pawjob.us (после прохождения Turnstile проверки)
// Обновляйте их, если сессия истекла.
// Можно задать через переменную окружения PAWJOB_COOKIES ( plain text, разделитель ; )
// или через PAWJOB_COOKIES_ENC (base64 от той же строки).
const PAWJOB_COOKIES_RAW = process.env.PAWJOB_COOKIES || 'lang=en; __Host-srebot_turnstile=1794236544.08ZRbn8-zaRLfZaXiY4gBpiB8lTgGAXDh-b9OzBNXMA; __Host-srebot_site=1794276144.oFjwgmC8Ur0BPLU0IZ-m0Q.dKCGB8xuulA3Hc-2E-lDeYCpl1VB8pgdPZ7igNt9_E4';
const PAWJOB_COOKIES_ENC = process.env.PAWJOB_COOKIES_ENC || 'bGFuZz1lbjsgX19Ib3N0LXNyZWJvdF90dXJuc3RpbGU9MTc5NDIzNjU0NC4wOFpSYm44LXphUkxmWmFYaVk0Z0JwaUI4bFRnR0FYRGgtYjlPekJOWE1BOyBfX0hvc3Qtc3JlYm90X3NpdGU9MTc5NDI3NjE0NC5vRmp3Z21DOFVyMEJQTFUwSVotbTBRLmRLQ0dCOHh1dWxBM0hjLTJFLWxEZVlDcGwxVkI4cGdkUFo3aWdOdDlfRTQ=';
function decodeCookies() {
    // Приоритет: plain text из env, потом base64 из env, потом вшитый base64
    if (process.env.PAWJOB_COOKIES) return process.env.PAWJOB_COOKIES;
    if (process.env.PAWJOB_COOKIES_ENC) return Buffer.from(process.env.PAWJOB_COOKIES_ENC, 'base64').toString();
    return Buffer.from(PAWJOB_COOKIES_ENC, 'base64').toString();
}

async function fetchJson(url, options = {}) {
    try {
        const resp = await axios.get(url, {
            timeout: 25000,
            headers: {
                'User-Agent': UA,
                'Accept': 'application/json',
                'Accept-Language': 'en-US,en;q=0.9,ru;q=0.8',
                'Accept-Encoding': 'gzip, deflate, br',
                'Connection': 'keep-alive',
                'Cookie': decodeCookies(),
                'Referer': 'https://sre.pawjob.us/',
                'Origin': 'https://sre.pawjob.us',
                ...options.headers,
            },
            ...options,
        });
        return resp.data;
    } catch (e) {
        if (e.response?.status === 403) {
            throw new Error('cloudflare');
        }
        throw e;
    }
}

// ---- Поиск игрока по нику: pawjob.us API ----
export async function searchPlayer(nick) {
    const data = await fetchJson(`${PAWJOB_BASE}/api/players/search?q=${encodeURIComponent(nick.trim())}`);
    if (!data?.results || data.results.length === 0) {
        return { error: 'not_found' };
    }
    const p = data.results[0];
    return {
        nick: p.nick || nick.trim(),
        uid: p.uid || null,
        squadron: p.squadron_name || null,
        squadron_clan_id: p.squadron_clan_id || null,
        squadron_long_name: p.squadron_long_name || null,
        level: null,
        title: null,
    };
}

// ---- Resolve regiment name -> clan_id via pawjob.us API ----
// Сначала ищем эскадру по названию, получаем clan_id, а потом уже
// запрашиваем полные данные по этому ID (как просил пользователь).
export async function getRegimentId(name) {
    const data = await fetchJson(`${PAWJOB_BASE}/api/squadrons/${encodeURIComponent(name.trim())}`);
    if (data?.error || data?.message) return null;
    return data.clan_id || null;
}

// ---- Состав эскадры по clan_id: pawjob.us API ----
export async function getSquadronById(clanId) {
    const data = await fetchJson(`${PAWJOB_BASE}/api/squadrons/${encodeURIComponent(clanId)}`);
    if (data?.error || data?.message) {
        return { error: 'not_found' };
    }
    const members = (data.players || []).map(p => ({
        name: p.nick,
        points: p.sqb_points || 0,
        uid: p.uid,
    }));
    return {
        id: data.clan_id,
        name: data.tag_name || data.long_name || String(clanId),
        long_name: data.long_name || null,
        members,
        totalMembers: data.squadron_summary?.player_count || members.length,
        totalPoints: data.squadron_summary?.points?.total_points || null,
        error: members.length === 0 ? 'not_found' : null,
    };
}

// Состав эскадры по названию (обёртка: сначала resolve в clan_id, затем запрос по id)
export async function getSquadron(clanId) {
    const resolvedId = await getRegimentId(clanId);
    if (!resolvedId) return { error: 'not_found' };
    return getSquadronById(resolvedId);
}

// ---- Техника игрока: pawjob.us API ----
export async function getPlayerVehicles(uid) {
    const data = await fetchJson(`${PAWJOB_BASE}/api/player/${encodeURIComponent(uid)}`);
    if (data?.error || data?.message) {
        return { error: 'not_found' };
    }
    return {
        nick: data.nick,
        squadron: data.squadron_name,
        squadron_clan_id: data.squadron_clan_id,
        vehicles: (data.vehicles || []).map(v => ({
            name: v.vehicle,
            internal: v.vehicle_internal,
            ...v.stats,
        })),
    };
}

// ============================================================
// ---- WTApi: профиль игрока по UID (для тикетов и /досье) ----
// POST /v1/game/profile принимает массив UID (до 5 штук).
// Возвращает публичный профиль: nick, clanTag/clanName, summary и т.д.
// ============================================================
async function getPlayerProfile(uid) {
    const id = String(uid || '').trim();
    if (!WTAPI_KEY || !id) return null;

    try {
        const resp = await axios.post(`${WTAPI_BASE}/v1/game/profile`, [id], {
            timeout: 20000,
            headers: wtapiHeaders({ 'Content-Type': 'application/json' }),
        });
        const profile = Array.isArray(resp.data) ? resp.data[0] : null;
        if (!profile || profile.error) return null;
        return profile;
    } catch (e) {
        const status = e.response?.status || e.code;
        // 5xx — игровой сервер временно недоступен, это не «игрок не найден»
        if (status === 500 || status === 502 || status === 503) {
            throw new Error('game_unavailable');
        }
        return null;
    }
}

// ---- WTApi: пакетная загрузка профилей (до 5 UID за запрос) ----
// Нужна для проверки техники у всего полка: один запрос на 5 игроков.
const PLAYER_PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;
const PLAYER_PROFILE_CACHE_LIMIT = 800;
const playerProfileCache = new Map(); // uid -> { at, profile }

async function getPlayerProfiles(uids) {
    const ids = [...new Set((uids || []).map(id => String(id || '').trim()).filter(Boolean))];
    const result = new Map(); // uid -> profile
    if (!WTAPI_KEY || !ids.length) return result;

    const now = Date.now();
    const missing = [];
    for (const id of ids) {
        const cached = playerProfileCache.get(id);
        if (cached && now - cached.at < PLAYER_PROFILE_CACHE_TTL_MS) result.set(id, cached.profile);
        else missing.push(id);
    }

    for (let i = 0; i < missing.length; i += 5) {
        const chunk = missing.slice(i, i + 5);
        try {
            const resp = await axios.post(`${WTAPI_BASE}/v1/game/profile`, chunk, {
                timeout: 30000,
                headers: wtapiHeaders({ 'Content-Type': 'application/json' }),
            });
            const list = Array.isArray(resp.data) ? resp.data : [];
            for (const profile of list) {
                if (!profile || profile.error) continue;
                const uid = String(profile.userid || '').trim();
                if (!uid) continue;
                result.set(uid, profile);
                playerProfileCache.set(uid, { at: Date.now(), profile });
            }
        } catch (e) {
            const status = e.response?.status || e.code;
            // 5xx — игровой сервер временно недоступен, это не «игрок не найден»
            if (status === 500 || status === 502 || status === 503) {
                throw new Error('game_unavailable');
            }
            console.warn('WTApi profile batch error:', status, e.message);
            // Пакет мог упасть целиком (таймаут, лимит), хотя отдельные профили доступны.
            // Пробуем догрузить их по одному, чтобы игроки не попадали в «нет данных».
            for (const uid of chunk) {
                try {
                    const profile = await getPlayerProfile(uid);
                    if (!profile) continue;
                    result.set(uid, profile);
                    playerProfileCache.set(uid, { at: Date.now(), profile });
                } catch { /* сервер недоступен — оставим игрока без данных */ }
            }
        }
    }

    if (playerProfileCache.size > PLAYER_PROFILE_CACHE_LIMIT) {
        let excess = playerProfileCache.size - PLAYER_PROFILE_CACHE_LIMIT;
        for (const key of playerProfileCache.keys()) {
            playerProfileCache.delete(key);
            if (--excess <= 0) break;
        }
    }

    return result;
}

// ---- WTApi: поиск игроков по началу ника ----
// POST /v1/game/search, ник передаётся в заголовке `nick`.
// Ответ — объект { "<uid>": "<nick>" }.
async function searchPlayersByNick(nick) {
    const query = String(nick || '').trim();
    if (!WTAPI_KEY || !query) return [];

    try {
        const resp = await axios.post(`${WTAPI_BASE}/v1/game/search`, {}, {
            timeout: 20000,
            headers: wtapiHeaders({ 'Content-Type': 'application/json', nick: query }),
        });
        const data = resp.data || {};
        return Object.entries(data)
            .map(([uid, name]) => ({ uid: String(uid), nick: String(name) }))
            .filter(p => p.uid && p.nick);
    } catch {
        return [];
    }
}

// ---- Найти профиль по нику: точное совпадение, иначе первый из поиска ----
async function findPlayerByNick(nick) {
    const query = String(nick || '').trim();
    if (!query) return null;

    const list = await searchPlayersByNick(query);
    if (!list.length) return null;

    const target = query.toLowerCase();
    const found = list.find(p => p.nick.toLowerCase() === target)
        || list.find(p => p.nick.toLowerCase().startsWith(target))
        || list[0];

    return getPlayerProfile(found.uid);
}

// ---- Игры эскадры: pawjob.us API ----
export async function getSquadronGames(clanId) {
    const data = await fetchJson(`${PAWJOB_BASE}/api/squadrons/${encodeURIComponent(clanId)}/games`);
    return {
        name: data.tag_name || clanId,
        games: (data.games || []).map(g => ({
            sessionId: g.session_id,
            timestamp: g.timestamp,
            mapName: g.map_name,
            players: g.players,
            playerCount: g.player_count,
            result: g.result,
            stats: g.stats,
        })),
    };
}

// ============================================================
// ---- Последние игры полка через WTApi /v1/replays/sort ----
// Документация: https://wtapi.dev/docs → «Search replays».
//
// ВАЖНО: старый код подключался к wss://wtapi.dev/v1/replays/ws/sqb и пытался
// сделать JSON.parse бинарного потока. WTApi отдаёт данные иначе:
//   • REST:  POST /v1/replays/sort → application/msgpack, карта { replayId: zstd(Envelope) }
//   • WS:    по одному сообщению на каждый НОВЫЙ обработанный бой, тоже zstd(Envelope)
// Envelope.body — protobuf LightReplay (схема v3, /schemas/v3/replay.proto).
// Поэтому в логах и был «мусор»: zstd+protobuf читали как UTF-8/JSON.
//
// Мы используем REST-сортировку: она сразу отдаёт последние N боёв полка,
// а не ждёт, пока полк сыграет новый бой в прямом эфире.
// ============================================================

const REPLAY_SCHEMA_VERSION = 3;

// --- минимальный msgpack-декодер (ровно те типы, что отдаёт WTApi) ---
function msgpackDecode(buf, start = 0) {
    let pos = start;
    const read = () => {
        const b = buf[pos++];
        if (b <= 0x7f) return b;
        if (b >= 0xe0) return b - 0x100;
        if ((b & 0xf0) === 0x80) {
            const n = b & 0x0f, obj = {};
            for (let i = 0; i < n; i++) { const k = read(); obj[k] = read(); }
            return obj;
        }
        if ((b & 0xf0) === 0x90) {
            const n = b & 0x0f, arr = [];
            for (let i = 0; i < n; i++) arr.push(read());
            return arr;
        }
        if ((b & 0xe0) === 0xa0) {
            const n = b & 0x1f;
            const s = buf.subarray(pos, pos + n).toString('utf8');
            pos += n;
            return s;
        }
        switch (b) {
            case 0xc0: return null;
            case 0xc2: return false;
            case 0xc3: return true;
            case 0xc4: { const n = buf[pos++]; const v = buf.subarray(pos, pos + n); pos += n; return v; }
            case 0xc5: { const n = buf.readUInt16BE(pos); pos += 2; const v = buf.subarray(pos, pos + n); pos += n; return v; }
            case 0xc6: { const n = buf.readUInt32BE(pos); pos += 4; const v = buf.subarray(pos, pos + n); pos += n; return v; }
            case 0xca: { const v = buf.readFloatBE(pos); pos += 4; return v; }
            case 0xcb: { const v = buf.readDoubleBE(pos); pos += 8; return v; }
            case 0xcc: return buf[pos++];
            case 0xcd: { const v = buf.readUInt16BE(pos); pos += 2; return v; }
            case 0xce: { const v = buf.readUInt32BE(pos); pos += 4; return v; }
            case 0xcf: { const v = Number(buf.readBigUInt64BE(pos)); pos += 8; return v; }
            case 0xd0: { const v = buf.readInt8(pos); pos += 1; return v; }
            case 0xd1: { const v = buf.readInt16BE(pos); pos += 2; return v; }
            case 0xd2: { const v = buf.readInt32BE(pos); pos += 4; return v; }
            case 0xd3: { const v = Number(buf.readBigInt64BE(pos)); pos += 8; return v; }
            case 0xd9: { const n = buf[pos++]; const s = buf.subarray(pos, pos + n).toString('utf8'); pos += n; return s; }
            case 0xda: { const n = buf.readUInt16BE(pos); pos += 2; const s = buf.subarray(pos, pos + n).toString('utf8'); pos += n; return s; }
            case 0xdb: { const n = buf.readUInt32BE(pos); pos += 4; const s = buf.subarray(pos, pos + n).toString('utf8'); pos += n; return s; }
            case 0xdc: { const n = buf.readUInt16BE(pos); pos += 2; const arr = []; for (let i = 0; i < n; i++) arr.push(read()); return arr; }
            case 0xdd: { const n = buf.readUInt32BE(pos); pos += 4; const arr = []; for (let i = 0; i < n; i++) arr.push(read()); return arr; }
            case 0xde: { const n = buf.readUInt16BE(pos); pos += 2; const obj = {}; for (let i = 0; i < n; i++) { const k = read(); obj[k] = read(); } return obj; }
            case 0xdf: { const n = buf.readUInt32BE(pos); pos += 4; const obj = {}; for (let i = 0; i < n; i++) { const k = read(); obj[k] = read(); } return obj; }
            default: throw new Error('msgpack: неизвестный тип 0x' + b.toString(16));
        }
    };
    const result = read();
    return { result, bytesRead: pos - start };
}

// --- минимальный protobuf-декодер: поле → массив значений ---
function readVarint(buf, pos) {
    let result = 0, shift = 0, b;
    do {
        b = buf[pos++];
        result += (b & 0x7f) * Math.pow(2, shift);
        shift += 7;
        if (shift > 56) throw new Error('protobuf: слишком длинный varint');
    } while (b & 0x80);
    return [result, pos];
}

function pbFields(buf) {
    const out = new Map();
    let pos = 0;
    while (pos < buf.length) {
        let key;
        [key, pos] = readVarint(buf, pos);
        const no = Math.floor(key / 8), wire = key & 7;
        let value;
        if (wire === 0) {
            [value, pos] = readVarint(buf, pos);
        } else if (wire === 1) {
            value = buf.subarray(pos, pos + 8); pos += 8;
        } else if (wire === 2) {
            let len;
            [len, pos] = readVarint(buf, pos);
            value = buf.subarray(pos, pos + len); pos += len;
        } else if (wire === 5) {
            value = buf.readFloatLE(pos); pos += 4;
        } else {
            throw new Error('protobuf: неподдерживаемый wire type ' + wire);
        }
        const list = out.get(no);
        if (list) list.push(value); else out.set(no, [value]);
    }
    return out;
}

const pbAll = (f, no) => f.get(no) || [];
const pbNum = (f, no, def = 0) => (f.get(no) ? Number(f.get(no)[0]) : def);
const pbStr = (f, no, def = '') => (f.get(no) ? Buffer.from(f.get(no)[0]).toString('utf8') : def);
const pbBool = (f, no, def = false) => (f.get(no) ? Boolean(f.get(no)[0]) : def);

// sint32 в protobuf кодируется зигзагом
function pbZigZag(n) {
    return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
}

function decodeReplayUnit(buf) {
    const f = pbFields(buf);
    return {
        used: pbBool(f, 1),
        unitId: pbStr(f, 2),
        unitName: pbStr(f, 3),
        unitType: pbStr(f, 4),
        unitClass: pbStr(f, 5),
        unitCountry: pbStr(f, 6),
    };
}

function decodeReplayPlayer(buf) {
    const f = pbFields(buf);
    return {
        pid: pbNum(f, 1),
        uid: pbStr(f, 2),
        name: pbStr(f, 3),
        tag: pbStr(f, 4),
        team: pbNum(f, 5),
        country: pbStr(f, 6),
        airKills: pbNum(f, 7),
        groundKills: pbNum(f, 8),
        assists: pbNum(f, 9),
        deaths: pbNum(f, 10),
        captures: pbNum(f, 11),
        score: pbNum(f, 12),
        missileEvades: pbNum(f, 13),
        shellInterceptions: pbNum(f, 14),
        teamKills: pbNum(f, 15),
        units: pbAll(f, 16).map(decodeReplayUnit),
        elo: f.get(17) ? (() => {
            const e = pbFields(f.get(17)[0]);
            return { start: pbNum(e, 1), end: pbNum(e, 2) };
        })() : null,
    };
}

function decodeClanElo(buf) {
    const f = pbFields(buf);
    return {
        tag: pbStr(f, 1),
        start: pbZigZag(pbNum(f, 2)),
        end: pbZigZag(pbNum(f, 3)),
    };
}

// LightReplay — шапка боя (схема /schemas/v3/replay.proto)
function decodeLightReplay(buf) {
    const f = pbFields(buf);
    return {
        id: pbStr(f, 1),
        type: pbStr(f, 2),
        missionMode: pbStr(f, 3),
        missionName: pbStr(f, 4),
        startTs: pbNum(f, 5),
        endTs: pbNum(f, 6),
        duration: pbNum(f, 7),
        difficulty: pbStr(f, 10),
        cluster: pbStr(f, 11),
        draw: pbBool(f, 12),
        winnerTeam: pbNum(f, 13),
        loserTeam: pbNum(f, 14),
        winnerTag: pbStr(f, 15),
        loserTag: pbStr(f, 16),
        clanElo: pbAll(f, 17).map(decodeClanElo),
        status: pbStr(f, 18),
        players: pbAll(f, 23).map(decodeReplayPlayer),
    };
}

// Envelope { schema_version = 1; kind = 2; body = 3 }
function decodeReplayEnvelope(buf) {
    const f = pbFields(buf);
    return {
        schemaVersion: pbNum(f, 1),
        kind: pbStr(f, 2),
        body: f.get(3) ? f.get(3)[0] : Buffer.alloc(0),
    };
}

// «╖85cm╖» → «85cm», чтобы сравнение с тегом/названием полка работало
function stripTagDecor(tag) {
    return (tag || '').replace(/[^\p{L}\p{N}]/gu, '');
}

function pickUnit(p) {
    return p.units.find(u => u.used) || p.units[0] || null;
}

function playerVehicle(p) {
    const unit = pickUnit(p);
    return unit ? cleanVehicleName(unit.unitName || unit.unitClass || '—') : '—';
}

// В названиях из датамайна/сайта иногда встречаются маркеры «◊»/«◇» —
// на карточке они выглядят как ромбики.
function cleanVehicleName(value) {
    return String(value || '')
        .replace(/[\u0000-\u001f\u2400-\u243f\u25c7\u25ca\ue000-\uf8ff]/g, '')
        .trim();
}

// Приводим LightReplay к формату, который ожидает buildRegimentReport в bot.js
function normalizeReplay(lr) {
    const toTeamPlayer = (p) => {
        const unit = pickUnit(p);
        // Полный сетап игрока из реплея (не только техника первого спавна).
        // По нему /пб полк рисует список машин под ником, как на карточке боя.
        const units = (Array.isArray(p.units) ? p.units : [])
            .map(u => ({
                unitId: u.unitId || '',
                name: cleanVehicleName(u.unitName || u.name || u.unitClass || ''),
                unitType: u.unitType || '',
                unitClass: u.unitClass || '',
                used: Boolean(u.used),
            }))
            .filter(u => u.name);
        return {
            nick: p.name || '?',
            name: p.name || '?',
            uid: p.uid,
            clanTag: p.tag || '',
            vehicle: playerVehicle(p),
            // внутренний id техники из игры (например us_m1a1_abrams) —
            // по нему берём иконку с внешнего API
            unitId: unit ? unit.unitId : '',
            // тип/класс из самой игры — надёжнее, чем угадывать по названию
            unitType: unit ? unit.unitType : '',
            unitClass: unit ? unit.unitClass : '',
            kills: p.airKills + p.groundKills,
            air_kills: p.airKills,
            ground_kills: p.groundKills,
            assists: p.assists || 0,
            captures: p.captures || 0,
            deaths: p.deaths,
            score: p.score,
            teamKills: p.teamKills || 0,
            units,
            elo: p.elo,
        };
    };
    const teams = { 1: [], 2: [] };
    for (const p of lr.players) {
        if (teams[p.team]) teams[p.team].push(toTeamPlayer(p));
    }

    // В ничьей winner_team/loser_team = 0, но теги всё равно заполнены:
    // winner_tag — тег команды 1, loser_tag — тег команды 2 (см. replay.proto).
    const winnerTeamNo = lr.draw ? 1 : lr.winnerTeam;
    const loserTeamNo = lr.draw ? 2 : lr.loserTeam;

    return {
        sessionId: lr.id,
        type: lr.type,
        timestamp: lr.startTs,
        starttime_unix: lr.startTs,
        endtime_unix: lr.endTs,
        duration: lr.duration,
        map_name: lr.missionName,
        mission_mode: lr.missionMode,
        // кластер сервера (EU/NA/CIS) — для подписи на карточке реплея
        cluster: lr.cluster,
        players: lr.players.map(p => p.name).filter(Boolean).join(','),
        tag_name: lr.winnerTag,
        // Изменение рейтинга полков в этом бою (start → end), для /стат полк
        clanElo: lr.clanElo,
        match: {
            map_name: lr.missionName,
            mission_mode: lr.missionMode,
            starttime_unix: lr.startTs,
            endtime_unix: lr.endTs,
            draw: lr.draw,
            winner_tag: lr.winnerTag,
            loser_tag: lr.loserTag,
            // embed сравнивает теги без «крылышек»: ╖85cm╖ → 85cm
            winning_squadron: stripTagDecor(lr.winnerTag),
            losing_squadron: stripTagDecor(lr.loserTag),
            winning_team: { players: teams[winnerTeamNo] || [] },
            losing_team: { players: teams[loserTeamNo] || [] },
        },
    };
}

// Разбирает ответ /v1/replays/sort (msgpack { decid: zstd(Envelope) })
function decodeSortResponse(data) {
    const map = msgpackDecode(Buffer.from(data)).result;
    if (!map || typeof map !== 'object') return [];

    const games = [];
    for (const value of Object.values(map)) {
        if (!value || !Buffer.isBuffer(value)) continue;
        try {
            // fzstd отдаёт Uint8Array — приводим к Buffer, иначе .toString('utf8') не работает
            const env = decodeReplayEnvelope(Buffer.from(zstdDecompress(value)));
            if (env.schemaVersion !== REPLAY_SCHEMA_VERSION) {
                console.warn('WTApi replay schema', env.schemaVersion, '!=', REPLAY_SCHEMA_VERSION);
            }
            // kind: "light" (LightReplay) | "full" (Replay, где шапка — поле 1)
            const headerBuf = env.kind === 'full' ? pbFields(env.body).get(1)?.[0] : env.body;
            if (!headerBuf) continue;
            const header = decodeLightReplay(headerBuf);
            if (header.status && header.status !== 'completed') continue;
            games.push(normalizeReplay(header));
        } catch (error) {
            // Один битый/неизвестный реплей не должен обнулять всю страницу сезона.
            console.warn('WTApi replay decode skipped:', error.message);
        }
    }
    return games;
}

function withReplayDataTimeout(promise, ms = 20000, label = 'данные реплея') {
    let timer = null;
    const timeout = new Promise(resolve => {
        timer = setTimeout(() => {
            console.warn(`War Thunder ${label}: таймаут ${ms}мс`);
            resolve(null);
        }, ms);
    });
    return Promise.race([
        promise.catch(e => {
            console.warn(`War Thunder ${label}: ошибка ${e.response?.status || e.code || e.message}`);
            return null;
        }),
        timeout,
    ]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

function buildEloResult(found) {
    if (!found) return null;
    const players = new Map();
    const byNick = new Map();
    for (const p of [
        ...(found?.match?.winning_team?.players || []),
        ...(found?.match?.losing_team?.players || []),
    ]) {
        const start = Number(p?.elo?.start);
        const end = Number(p?.elo?.end);
        if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
        const value = { start, end, delta: end - start };
        if (p.uid) players.set(String(p.uid), value);
        if (p.nick) byNick.set(String(p.nick).toLowerCase(), value);
    }

    const clanElo = Array.isArray(found.clanElo) ? found.clanElo : [];
    if (!clanElo.length && players.size === 0) return null;
    return { clanElo, players, byNick };
}

// ---- Локальный запасной расчёт рейтинга ---------------------------------
// WTApi и pawjob периодически недоступны, поэтому рейтинг считаем сами:
//   • личный рейтинг — Elo с опорой на 1500 и K=32 (совпадает с официальным
//     «personal clan rating» в подавляющем большинстве боёв);
//   • рейтинг полка — официальная формула: сумма топ-20 личных рейтингов
//     плюс сумма остальных / 20.
// Текущие (послебоевые) значения берём с публичной страницы клана
// warthunder.com, а начало боя восстанавливаем вычитанием дельты.

const REPLAY_ELO_HISTORY_TTL_MS = 5 * 60 * 1000;
const REPLAY_ELO_HISTORY_MAX_AGE_SEC = 14 * 24 * 3600;
const REPLAY_ELO_FRESH_MATCH_SEC = 3 * 3600;
let replayEloHistoryState = { at: 0, data: null };
let replayEloHistoryBuild = null;

function normalizeEloNick(value) {
    return String(value || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function pushEloHistory(map, key, record) {
    if (!key) return;
    let list = map.get(key);
    if (!list) {
        list = [];
        map.set(key, list);
    }
    list.push(record);
}

async function loadReplayEloHistory(force = false) {
    if (!force && replayEloHistoryState.data && Date.now() - replayEloHistoryState.at < REPLAY_ELO_HISTORY_TTL_MS) {
        return replayEloHistoryState.data;
    }
    if (replayEloHistoryBuild) return replayEloHistoryBuild;

    replayEloHistoryBuild = (async () => {
        const dirs = [REPLAYS_DIR, path.join(process.cwd(), 'data-seed', 'replays')];
        const files = [];
        for (const dir of dirs) {
            try {
                const names = await fs.readdir(dir);
                for (const name of names) {
                    if (name.endsWith('.json')) files.push(path.join(dir, name));
                }
            } catch {
                // папки может не быть — это нормально
            }
        }

        const data = {
            bySession: new Map(),
            playerByUid: new Map(),
            playerByNick: new Map(),
            clanByTag: new Map(),
            files: files.length,
        };

        for (const file of files) {
            let parsed;
            try {
                parsed = JSON.parse(await fs.readFile(file, 'utf8'));
            } catch {
                continue;
            }
            const game = parsed?.game?.match ? parsed.game : (parsed?.match ? parsed : null);
            if (!game?.match) continue;
            // Для парсерного пути доверяем только собственным результатам .wrpl,
            // а не старым снимкам, полученным от внешних replay API.
            if (game.source !== 'wrpl') continue;

            const sessionId = String(game.sessionId || parsed.sessionId || path.basename(file, '.json'));
            const ts = Number(game.endtime_unix || game.starttime_unix || game.timestamp || parsed.savedAt || 0);
            const teams = [
                { won: true, players: game.match.winning_team?.players || [] },
                { won: false, players: game.match.losing_team?.players || [] },
            ];
            const players = [];

            for (const team of teams) {
                for (const player of team.players) {
                    const start = Number(player?.elo?.start);
                    const end = Number(player?.elo?.end);
                    if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end <= 0) continue;

                    const record = {
                        uid: player.uid != null ? String(player.uid) : '',
                        nick: String(player.nick || player.name || ''),
                        start,
                        end,
                        delta: end - start,
                        ts,
                        sessionId,
                        won: team.won,
                    };
                    players.push(record);
                    pushEloHistory(data.playerByUid, record.uid, record);
                    pushEloHistory(data.playerByNick, normalizeEloNick(record.nick), record);
                }
            }

            const clanElo = (Array.isArray(game.clanElo) ? game.clanElo : [])
                .map(item => ({
                    tag: String(item?.tag || ''),
                    start: Number(item?.start),
                    end: Number(item?.end),
                }))
                .filter(item => item.tag && Number.isFinite(item.start) && Number.isFinite(item.end));
            for (const item of clanElo) {
                pushEloHistory(data.clanByTag, stripTagDecorSite(item.tag).toLowerCase(), {
                    ts,
                    sessionId,
                    start: item.start,
                    end: item.end,
                });
            }

            if (!players.length && !clanElo.length) continue;

            const playerMap = new Map();
            const byNick = new Map();
            for (const player of players) {
                const value = { start: player.start, end: player.end, delta: player.delta };
                if (player.uid) playerMap.set(player.uid, value);
                if (player.nick) {
                    const key = normalizeEloNick(player.nick);
                    byNick.set(key, value);
                }
            }
            data.bySession.set(sessionId, { clanElo, players: playerMap, byNick, ts });
        }

        for (const map of [data.playerByUid, data.playerByNick, data.clanByTag]) {
            for (const list of map.values()) list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        }

        replayEloHistoryState = { at: Date.now(), data };
        return data;
    })().finally(() => {
        replayEloHistoryBuild = null;
    });

    return replayEloHistoryBuild;
}

function findReplayEloHistoryRecord(map, key, ts) {
    if (!key || !map) return null;
    const list = map.get(key);
    if (!Array.isArray(list) || !list.length) return null;
    const target = Number(ts) || 0;

    if (target > 0) {
        for (let i = list.length - 1; i >= 0; i--) {
            const record = list[i];
            if (Number(record.ts) <= target + 120) {
                if (target - Number(record.ts) <= REPLAY_ELO_HISTORY_MAX_AGE_SEC) return record;
                return null;
            }
        }
        const first = list[0];
        if (first && Number(first.ts) - target <= 6 * 3600) return first;
        return null;
    }
    return list[list.length - 1] || null;
}

function findNextReplayEloHistoryRecord(map, key, ts) {
    if (!key || !map) return null;
    const list = map.get(key);
    if (!Array.isArray(list) || !list.length) return null;
    const target = Number(ts) || 0;
    for (const record of list) {
        if (Number(record.ts) > target + 120) {
            return Number(record.ts) - target <= 6 * 3600 ? record : null;
        }
    }
    return null;
}

// Официальная формула личного рейтинга: ожидание от «опорного» 1500,
// K зависит от дивизиона. Округление и защита от нулевой дельты.
function replayEloDelta(startRating, won) {
    const rating = Math.max(0, Number(startRating) || 1500);
    const expected = 1 / (1 + Math.pow(10, (1500 - rating) / 400));
    const k = rating >= 2400 ? 16 : rating >= 2100 ? 24 : 32;
    const raw = Math.round(k * ((won ? 1 : 0) - expected));
    return won ? Math.max(1, raw) : Math.min(-1, raw);
}

// Восстанавливает начало боя по известному рейтингу после боя.
// Дельта зависит от рейтинга ДО боя, поэтому подбираем её итеративно.
function replayEloWindowFromEnd(endRating, won) {
    const end = Math.max(0, Number(endRating) || 0);
    let start = end;
    for (let i = 0; i < 4; i += 1) {
        const delta = replayEloDelta(start, won);
        const next = Math.max(0, end - delta);
        if (next === start) break;
        start = next;
    }
    return { start, end, delta: end - start };
}

function buildEloResultFromHistory(record) {
    if (!record) return null;
    if (!record.players?.size && !record.clanElo?.length) return null;
    return {
        clanElo: record.clanElo || [],
        players: record.players || new Map(),
        byNick: record.byNick || new Map(),
    };
}

function replayClanTagKey(value) {
    return stripTagDecorSite(value).toLowerCase();
}

// Восстанавливает рейтинги по публичным страницам клана и локальной истории.
async function buildSiteEloForGame(game, history = null) {
    if (!game?.match) return null;
    const match = game.match;
    const teams = [
        {
            won: true,
            tag: String(match.winner_tag || match.winning_squadron || '').trim(),
            players: match.winning_team?.players || [],
        },
        {
            won: false,
            tag: String(match.loser_tag || match.losing_squadron || '').trim(),
            players: match.losing_team?.players || [],
        },
    ].filter(team => team.players.length);

    if (!teams.length) return null;

    const gameTs = Number(game.endtime_unix || match.endtime_unix || game.starttime_unix || match.starttime_unix || 0);
    const nowSec = Date.now() / 1000;
    const isFresh = gameTs > 0 && nowSec - gameTs <= REPLAY_ELO_FRESH_MATCH_SEC;

    const [profiles, historyData] = await Promise.all([
        Promise.all(teams.map(team => (
            team.tag ? resolveClanProfileByTag(team.tag).catch(() => null) : Promise.resolve(null)
        ))),
        history ? Promise.resolve(history) : loadReplayEloHistory().catch(() => null),
    ]);

    const result = {
        clanElo: [],
        players: new Map(),
        byNick: new Map(),
        source: 'warthunder',
    };

    for (let teamIndex = 0; teamIndex < teams.length; teamIndex += 1) {
        const team = teams[teamIndex];
        const profile = profiles[teamIndex] || null;
        const currentByNick = new Map();
        if (profile?.members?.length) {
            for (const member of profile.members) {
                const key = normalizeEloNick(member.name);
                if (key) currentByNick.set(key, Number(member.rating) || 0);
            }
        }

        const deltaByNick = new Map();
        for (const player of team.players) {
            const uid = player.uid != null ? String(player.uid) : '';
            const rawNick = String(player.nick || player.name || '');
            const nickKey = normalizeEloNick(rawNick);
            const prev = historyData
                ? findReplayEloHistoryRecord(historyData.playerByUid, uid, gameTs)
                    || findReplayEloHistoryRecord(historyData.playerByNick, nickKey, gameTs)
                : null;
            const next = historyData
                ? findNextReplayEloHistoryRecord(historyData.playerByUid, uid, gameTs)
                    || findNextReplayEloHistoryRecord(historyData.playerByNick, nickKey, gameTs)
                : null;
            const current = currentByNick.get(nickKey);

            let start;
            let end;
            let delta;

            if (isFresh && Number.isFinite(current) && current > 0) {
                // Бой только что закончился: страница клана показывает рейтинг после него.
                ({ start, end, delta } = replayEloWindowFromEnd(current, team.won));
            } else if (prev && Number.isFinite(prev.end) && prev.end > 0 && (!prev.ts || gameTs - Number(prev.ts) <= 6 * 3600)) {
                start = prev.end;
                delta = replayEloDelta(start, team.won);
                end = start + delta;
            } else if (next && Number.isFinite(next.start) && next.start > 0) {
                ({ start, end, delta } = replayEloWindowFromEnd(next.start, team.won));
            } else if (Number.isFinite(current) && current > 0) {
                ({ start, end, delta } = replayEloWindowFromEnd(current, team.won));
            } else {
                // Нет ни истории, ни страницы клана — не выдумываем рейтинг.
                continue;
            }

            const value = { start, end, delta };
            if (uid) result.players.set(uid, value);
            if (nickKey) {
                result.byNick.set(nickKey, value);
                const rawKey = rawNick.toLowerCase();
                if (rawKey && rawKey !== nickKey) result.byNick.set(rawKey, value);
            }
            if (nickKey) deltaByNick.set(nickKey, delta);
        }

        if (profile) {
            const tagKey = replayClanTagKey(team.tag || profile.tag || '');
            const prevClan = historyData && tagKey
                ? findReplayEloHistoryRecord(historyData.clanByTag, tagKey, gameTs)
                : null;
            const nextClan = historyData && tagKey
                ? findNextReplayEloHistoryRecord(historyData.clanByTag, tagKey, gameTs)
                : null;

            const afterMembers = (profile.members || []).map(member => ({
                ...member,
                rating: Number(member.rating) || 0,
            }));
            const beforeMembers = afterMembers.map(member => {
                const delta = deltaByNick.get(normalizeEloNick(member.name));
                return delta ? { ...member, rating: member.rating - delta } : member;
            });
            const afterFormula = clanRatingFromMembers(afterMembers);
            const beforeFormula = clanRatingFromMembers(beforeMembers);

            let start = null;
            let end = null;
            let delta = null;

            if (!isFresh && prevClan && nextClan && Number.isFinite(prevClan.end) && Number.isFinite(nextClan.start)) {
                // Между двумя известными боями полка — берём точные границы из истории.
                start = prevClan.end;
                end = nextClan.start;
                delta = end - start;
            } else {
                end = Number.isFinite(profile.squadronRating) && profile.squadronRating > 0
                    ? profile.squadronRating
                    : afterFormula;
                if (Number.isFinite(afterFormula) && Number.isFinite(beforeFormula)) {
                    delta = afterFormula - beforeFormula;
                } else if (deltaByNick.size) {
                    // Без списка участников считаем всех участников «обычными»
                    // (вес 1/20), чтобы не получить завышенную дельту.
                    let sum = 0;
                    for (const value of deltaByNick.values()) sum += value;
                    delta = Math.round(sum / 20);
                }
                if (Number.isFinite(end) && Number.isFinite(delta)) start = end - delta;
            }

            if (Number.isFinite(start) && Number.isFinite(end)) {
                result.clanElo.push({ tag: team.tag || profile.tag || '', start, end });
            }
        }
    }

    if (!result.players.size && !result.clanElo.length) return null;
    return result;
}

// Изменения рейтинга для конкретного боя: clanElo полков и elo игроков.
// Возвращает { clanElo: [{tag,start,end}], players: Map(uid → {start,end}), byNick }.
export async function getReplayEloForGame(game) {
    // Совместимость для старых вызывающих модулей: карточки реплеев больше
    // не обращаются к WTApi, только к parser cache и официальным страницам WT.
    return getReplayEloFromParserAndWarThunder(game);
}

const parserSiteReplayEloCache = new Map(); // sessionId -> { at, value }
const PARSER_SITE_ELO_TTL_MS = 5 * 60 * 1000;
const PARSER_SITE_ELO_MISS_TTL_MS = 60 * 1000;

/** Ratings from our parsed .wrpl cache, then official War Thunder clan pages only. */
export async function getReplayEloFromParserAndWarThunder(game) {
    const sessionId = String(game?.sessionId || '').trim();
    if (!sessionId) return null;
    const cached = parserSiteReplayEloCache.get(sessionId);
    if (cached && Date.now() - cached.at < (cached.value ? PARSER_SITE_ELO_TTL_MS : PARSER_SITE_ELO_MISS_TTL_MS)) {
        return cached.value;
    }

    let value = buildEloResult(game);
    if (!value) {
        const history = await loadReplayEloHistory().catch(() => null);
        value = buildEloResultFromHistory(history?.bySession?.get(sessionId));
        if (!value) {
            value = await withReplayDataTimeout(
                buildSiteEloForGame(game, history),
                25000,
                'рейтинга из официального сайта'
            );
        }
    }

    while (parserSiteReplayEloCache.size >= 40) {
        const oldest = parserSiteReplayEloCache.keys().next().value;
        if (oldest === undefined) break;
        parserSiteReplayEloCache.delete(oldest);
    }
    parserSiteReplayEloCache.set(sessionId, { at: Date.now(), value: value || null });
    return value || null;
}

// Бои полка в диапазоне [fromTs, toTs] с постраничной загрузкой назад.
// WTApi отдаёт максимум 100 реплеев за запрос (сортировка по end_ts вниз),
// поэтому двигаем toTs к самому старому бою страницы, пока не дойдём до fromTs.
async function fetchSqbReplaysRange(clanTag, fromTs, toTs, maxPages = 10, playerId = null) {
    const lower = Math.max(0, Math.floor(Number(fromTs) || 0));
    let cursor = Math.floor(Number(toTs) || Math.floor(Date.now() / 1000));
    const seen = new Set();
    const games = [];
    const playerFilter = String(playerId || '').trim();

    for (let page = 0; page < maxPages && cursor > lower; page += 1) {
        let batch;
        try {
            const body = { sortField: 'sqb', clanTag, count: 100, fromTs: lower, toTs: cursor, fullData: false };
            if (playerFilter) body.playerId = playerFilter;
            const resp = await axios.post(
                `${WTAPI_BASE}/v1/replays/sort`,
                body,
                {
                    timeout: 25000,
                    responseType: 'arraybuffer',
                    headers: wtapiHeaders({ 'Content-Type': 'application/json' }),
                }
            );
            batch = decodeSortResponse(resp.data);
        } catch (e) {
            console.error('WTApi replays/sort range error:', e.response?.status || e.code, e.message);
            break;
        }
        if (batch.length === 0) break;

        let oldest = Infinity;
        for (const game of batch) {
            const start = Number(game.starttime_unix || game.endtime_unix || 0);
            if (start > 0) oldest = Math.min(oldest, start);
            const id = String(game.sessionId || '');
            if (id) {
                if (seen.has(id)) continue;
                seen.add(id);
            }
            if (start > 0 && start < lower) continue;
            games.push(game);
        }

        if (!Number.isFinite(oldest)) break;
        // Сдвигаем верхнюю границу на секунду назад, чтобы не зациклиться
        const nextCursor = oldest - 1;
        if (nextCursor >= cursor) break;
        cursor = nextCursor;
    }

    games.sort((a, b) => (b.endtime_unix || 0) - (a.endtime_unix || 0));
    return games;
}

// ============================================================
// ---- Локальный кэш реплеев: папка data/replays ----
// Каждый бой хранится отдельным JSON-файлом <sessionId>.json:
//   { savedAt, clanTag, tagKey, game }
// Поиск сначала читает эту папку (если данные свежие) и только потом идёт
// в WTApi. Команда /поиск сброс удаляет все файлы оттуда.
// ============================================================

const REPLAYS_DIR = process.env.REPLAYS_DIR
    ? path.resolve(process.env.REPLAYS_DIR)
    : path.join(process.cwd(), 'data', 'replays');
// Сколько минут кэш считается свежим (в течение этого времени не ходим в API)
const REPLAY_CACHE_TTL_MS = Math.max(1, Number(process.env.REPLAY_CACHE_TTL_MIN) || 10) * 60 * 1000;
// Файлы старше этого срока удаляем, чтобы папка не росла бесконечно
const REPLAY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const REPLAY_MAX_FILES = 1000;
// Скачанные части .wrpl кэшируются на диске. Лимит (400 МБ по умолчанию),
// TTL и удаление старых файлов при нехватке места живут в wrpl/cache-cleanup.js,
// чтобы парсер и wt-api подчинялись одним и тем же правилам.
let lastPartCachePruneAt = 0;

async function ensureReplaysDir() {
    await fs.mkdir(REPLAYS_DIR, { recursive: true });
}

function replayFilePath(game) {
    const id = String(game.sessionId || game.id || '').replace(/[^A-Za-z0-9_.-]/g, '');
    const name = id || (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    return path.join(REPLAYS_DIR, name + '.json');
}

// Удаляет старые файлы и лишние по количеству
async function pruneReplayCache() {
    let names;
    try { names = await fs.readdir(REPLAYS_DIR); } catch { return; }
    const files = [];
    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        const full = path.join(REPLAYS_DIR, name);
        try {
            const stat = await fs.stat(full);
            if (Date.now() - stat.mtimeMs > REPLAY_MAX_AGE_MS) {
                await fs.unlink(full).catch(() => {});
            } else {
                files.push({ full, mtimeMs: stat.mtimeMs });
            }
        } catch { /* пропускаем битые */ }
    }
    if (files.length > REPLAY_MAX_FILES) {
        files.sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const f of files.slice(0, files.length - REPLAY_MAX_FILES)) {
            await fs.unlink(f.full).catch(() => {});
        }
    }
}

async function pruneReplayPartCache(force = false) {
    const now = Date.now();
    if (!force && now - lastPartCachePruneAt < 60 * 60 * 1000) return 0;
    lastPartCachePruneAt = now;

    try {
        const result = enforcePartCacheLimits(REPLAYS_DIR);
        if (result.removed > 0) {
            console.log(
                `🧹 Очистка кэша .wrpl: удалено ${result.removed} файлов, ` +
                `${(result.bytes / 1024 / 1024).toFixed(1)} МБ (${result.reason || 'ttl'})`
            );
        }
        return result.removed;
    } catch (e) {
        console.error('Очистка кэша .wrpl:', e.message);
        return 0;
    }
}

function isReplayComplete(game) {
    if (!game) return false;
    // Записи, сделанные новым парсером, всегда помечают наличие results.
    // Старые wrpl-записи без этой метки могли быть собраны с неверными
    // никами/полками — их лучше пересобрать из .wrpl, чем показывать.
    if (game.source === 'wrpl' && game._hasResults !== true) return false;
    const players = [
        ...(game?.match?.winning_team?.players || []),
        ...(game?.match?.losing_team?.players || []),
    ];
    if (!players.length) return false;
    // Полный бой — есть техника/стата из results. Это же правило подходит
    // для старых записей из WTApi, у которых нет поля source.
    return players.some(p => (p.vehicle && p.vehicle !== '—') || Number(p.kills) > 0 || Number(p.score) > 0 || Number(p.deaths) > 0);
}

async function saveReplaysToCache(clanTag, games, aliasTags = []) {
    if (!games.length) return;
    const savedAt = Date.now();
    const baseKeys = [...new Set(
        [clanTag, ...aliasTags]
            .filter(Boolean)
            .map(t => stripTagDecor(t).toLowerCase())
            .filter(Boolean)
    )];
    try {
        await ensureReplaysDir();
        for (const game of games) {
            const file = replayFilePath(game);
            let existing = null;
            try { existing = JSON.parse(await fs.readFile(file, 'utf8')); } catch {}
            const mergedKeys = [...new Set([...(existing?.tagKeys || []), ...baseKeys])];
            const payload = JSON.stringify({
                savedAt,
                clanTag: clanTag || existing?.clanTag || null,
                tagKeys: mergedKeys,
                complete: isReplayComplete(game),
                game,
            });
            await fs.writeFile(file, payload, 'utf8').catch(() => {});
        }
        await pruneReplayCache();
        rememberClanTags(clanTag, ...aliasTags);
    } catch (e) {
        console.error('Не удалось сохранить реплеи в кэш:', e.message);
    }
}

async function listAllCachedReplayEntries() {
    let names;
    try { names = await fs.readdir(REPLAYS_DIR); } catch { return []; }
    const entries = [];
    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        const full = path.join(REPLAYS_DIR, name);
        try {
            const payload = JSON.parse(await fs.readFile(full, 'utf8'));
            if (payload?.game?.sessionId) entries.push({ file: full, payload });
        } catch {}
    }
    return entries;
}

// Возвращает { games, tag, savedAt } из папки data/replays.
// allowStale=true — брать даже просроченные файлы (запасной вариант, если API недоступен).
async function readReplaysFromCache(query, limit, allowStale = false) {
    const tagKey = stripTagDecor(query).toLowerCase();
    const now = Date.now();
    const games = [];
    let savedAt = 0;
    let tag = null;

    let names;
    try { names = await fs.readdir(REPLAYS_DIR); } catch { return { games: [], tag: null, savedAt: 0 }; }

    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        try {
            const payload = JSON.parse(await fs.readFile(path.join(REPLAYS_DIR, name), 'utf8'));
            if (!payload || !payload.game) continue;
            // Непоказываемые заготовки (results ещё не выложены Gaijin) в ответы не попадают.
            if (!isReplayComplete(payload.game)) continue;

            if (!allowStale && payload.savedAt && now - payload.savedAt > REPLAY_CACHE_TTL_MS) continue;

            // tagKeys — новый формат, tagKey — старый (на случай уже сохранённых файлов)
            const keys = Array.isArray(payload.tagKeys)
                ? payload.tagKeys
                : [payload.tagKey || stripTagDecor(payload.clanTag || '').toLowerCase()];
            if (!keys.includes(tagKey)) continue;

            games.push(payload.game);
            if ((payload.savedAt || 0) > savedAt) {
                savedAt = payload.savedAt || 0;
                tag = payload.clanTag || tag;
            }
        } catch { /* битый json — пропускаем */ }
    }

    games.sort((a, b) => (b.endtime_unix || 0) - (a.endtime_unix || 0));
    return { games: games.slice(0, limit), tag, savedAt };
}

// Удаляет все файлы реплеев (используется командой /поиск сброс)
async function clearReplayCache() {
    let names;
    try { names = await fs.readdir(REPLAYS_DIR); } catch { return 0; }
    let removed = 0;
    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        try {
            await fs.unlink(path.join(REPLAYS_DIR, name));
            removed += 1;
        } catch { /* пропускаем */ }
    }
    knownClanTags.clear();
    return removed;
}

// ============================================================
// ---- Подсказки тегов полков для автодополнения ----
// Держим в памяти теги, которые бот уже встречал в кэше реплеев.
// Это позволяет подсказывать реальные теги (85cm, REIZ, ...) без запросов
// к API на каждое нажатие клавиши в Discord.
// ============================================================

const knownClanTags = new Set();

function rememberClanTags(...tags) {
    for (const tag of tags) {
        const clean = stripTagDecor(tag || '');
        if (clean && !/^\d{6,}$/.test(clean)) knownClanTags.add(clean);
    }
}

// Однократно читаем папку data/replays, чтобы подсказки работали сразу
// после старта бота (даже если в этом процессе ещё не было поисков).
async function primeKnownClanTags() {
    let names;
    try { names = await fs.readdir(REPLAYS_DIR); } catch { return; }
    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        try {
            const payload = JSON.parse(await fs.readFile(path.join(REPLAYS_DIR, name), 'utf8'));
            if (!payload) continue;
            rememberClanTags(payload.clanTag, ...(Array.isArray(payload.tagKeys) ? payload.tagKeys : []));
        } catch { /* битый файл — пропускаем */ }
    }
}

function getKnownClanTags() {
    return [...knownClanTags];
}

// Прогрев в фоне при загрузке модуля (не блокирует старт бота)
ensureReplaysDir().then(primeKnownClanTags).catch(() => {});

function gameMatchesClanQuery(game, query) {
    const key = siteClanKey(query);
    if (!key) return true;
    const vals = [
        game?.clanTag,
        game?.tag_name,
        game?.match?.winning_squadron,
        game?.match?.losing_squadron,
        game?.match?.winner_tag,
        game?.match?.loser_tag,
        ...(Array.isArray(game?._clanTags) ? game._clanTags : []),
    ].filter(Boolean);
    if (vals.some(v => siteClanKey(v) === key)) return true;
    // fallback: проверить игроков
    const teams = [game?.match?.winning_team?.players, game?.match?.losing_team?.players];
    for (const t of teams) {
        if (!Array.isArray(t)) continue;
        if (t.some(p => siteClanKey(p?.clanTag || p?.clan || '') === key)) return true;
    }
    return false;
}

function filterGamesForClan(games, query) {
    const list = Array.isArray(games) ? games : [];
    const filtered = list.filter(g => gameMatchesClanQuery(g, query));
    // если фильтр всё выкинул (нет метаданных клана в старом кэше) — не ломаем поведение
    return filtered.length ? filtered : list;
}

// regimentNameOrTag — тег полка (лучше с «крылышками», например ╖85cm╖)
// Работает без wtapi.dev: берёт бои из локального кэша (data/replays),
// а при наличии WT_COOKIE может подтянуть новые бои с сайта warthunder.com и распарсить .wrpl.
const clanQueryResolutionCache = new Map();
const CLAN_QUERY_TTL_MS = 60 * 60 * 1000;

async function resolveClanQueryCandidates(query) {
    const key = stripTagDecorSite(query).toLowerCase();
    const now = Date.now();
    const cached = clanQueryResolutionCache.get(key);
    if (cached && now - cached.at < CLAN_QUERY_TTL_MS) return cached.candidates;

    const candidates = [query];
    try {
        const info = await getRegimentFullNameWTApi(query);
        if (info?.tag) candidates.push(info.tag);
        if (info?.name) candidates.push(info.name);
    } catch { /* остаёмся с введённым значением */ }

    const result = [...new Set(candidates.map(v => String(v || '').trim()).filter(Boolean))];
    if (result.length) clanQueryResolutionCache.set(key, { candidates: result, at: now });
    return result;
}

async function readCachedForCandidates(candidates, limit, allowStale = false) {
    const byId = new Map();
    let tag = null;
    let savedAt = 0;

    const findTagInGame = (game, key) => {
        if (!key) return null;
        const players = [
            ...(game?.match?.winning_team?.players || []),
            ...(game?.match?.losing_team?.players || []),
        ];
        const values = [
            game?.tag_name,
            game?.match?.winner_tag,
            game?.match?.loser_tag,
            ...(Array.isArray(game?._clanTags) ? game._clanTags : []),
            ...players.map(p => p?.clanTag),
        ].filter(Boolean);
        return values.find(v => stripTagDecorSite(v).toLowerCase() === key) || null;
    };

    for (const q of candidates) {
        try {
            const r = await readReplaysFromCache(q, limit, allowStale);
            for (const game of r.games) {
                const id = String(game?.sessionId || '');
                if (!id || byId.has(id)) continue;
                byId.set(id, game);
            }
            if (!tag) {
                const key = stripTagDecorSite(q).toLowerCase();
                for (const game of r.games) {
                    const found = findTagInGame(game, key);
                    if (found) { tag = found; break; }
                }
            }
            savedAt = Math.max(savedAt, r.savedAt || 0);
        } catch { /* пробуем следующее имя */ }
    }

    let games = [...byId.values()];
    if (candidates.length > 1) {
        const filtered = games.filter(g => candidates.some(q => gameMatchesClanQuery(g, q)));
        if (filtered.length) games = filtered;
    }
    games.sort((a, b) => (b.endtime_unix || 0) - (a.endtime_unix || 0));
    return { games: games.slice(0, limit), tag, savedAt };
}

// Свежие файлы могли обновиться только для части боёв (TTL 10 минут).
// Чтобы не терять остальные завершённые бои полка, дополняем свежую выборку
// устаревшими файлами из того же кэша и сортируем по времени боя.
async function readFreshWithStale(candidates, limit) {
    const fresh = await readCachedForCandidates(candidates, limit, false);
    if (!fresh.games.length) return { ...fresh, stale: false };

    const stale = await readCachedForCandidates(candidates, limit, true);
    const byId = new Map();
    for (const game of [...fresh.games, ...stale.games]) {
        const id = String(game?.sessionId || '');
        if (id && !byId.has(id)) byId.set(id, game);
    }
    const games = [...byId.values()]
        .sort((a, b) => (b.endtime_unix || 0) - (a.endtime_unix || 0))
        .slice(0, limit);
    return {
        games,
        tag: fresh.tag || stale.tag,
        savedAt: Math.max(fresh.savedAt || 0, stale.savedAt || 0),
        stale: false,
    };
}

// Один проход по кэшу для нескольких вариантов названия/тега.
// Нужен странице составов: там мы заранее знаем и название, и тег полка,
// а читать всю папку реплеев по три раза подряд слишком дорого.
async function getCachedGamesForClans(queries, limit = 8, options = {}) {
    const keys = new Set(
        (Array.isArray(queries) ? queries : [queries])
            .map(value => stripTagDecorSite(value).toLowerCase())
            .filter(Boolean)
    );
    if (!keys.size) return { games: [], tags: [] };

    const allowStale = options.allowStale !== false;
    const now = Date.now();
    const byId = new Map();
    const tags = new Set();

    let entries;
    try {
        entries = await listAllCachedReplayEntries();
    } catch {
        return { games: [], tags: [] };
    }

    for (const { payload } of entries) {
        const game = payload?.game;
        if (!game || !isReplayComplete(game)) continue;
        if (!allowStale && payload.savedAt && now - payload.savedAt > REPLAY_CACHE_TTL_MS) continue;

        const entryKeys = Array.isArray(payload.tagKeys) && payload.tagKeys.length
            ? payload.tagKeys
            : [payload.tagKey || stripTagDecorSite(payload.clanTag || '').toLowerCase()];
        const matches = entryKeys.some(value => keys.has(stripTagDecorSite(value).toLowerCase()));
        if (!matches) continue;

        const id = String(game.sessionId || '');
        if (!id || byId.has(id)) continue;
        byId.set(id, game);
        if (payload.clanTag) tags.add(payload.clanTag);
    }

    const games = [...byId.values()]
        .sort((a, b) => (b.endtime_unix || 0) - (a.endtime_unix || 0))
        .slice(0, Math.max(1, Number(limit) || 8));
    return { games, tags: [...tags] };
}

async function getRegimentReplayGames(regimentNameOrTag, limit = 5, options = {}) {
    const query = String(regimentNameOrTag || '').trim();
    if (!query) return { tag: null, games: [] };
    const skipCache = options.skipCache === true;

    // 1. Свежий кэш с диска по введённому значению — быстрый путь.
    if (!skipCache) {
        try {
            const cached = await readFreshWithStale([query], limit);
            if (cached.games.length > 0) {
                return { tag: cached.tag || query, games: cached.games, fromCache: true };
            }
        } catch (e) {
            console.error('Чтение кэша реплеев:', e.message);
        }
    }

    // Только локальный кэш, без обращения к WTApi и сайту. Нужен помощнику,
    // чтобы ответ на вопрос о составе не ждал внешние сервисы.
    if (options.cacheOnly === true) {
        try {
            const stale = await readCachedForCandidates([query], limit, true);
            if (stale.games.length > 0) {
                return { tag: stale.tag || query, games: stale.games, fromCache: true, stale: true };
            }
        } catch { /* ignore */ }
        return { tag: null, games: [] };
    }

    // Тег в кэше хранится без декоративных символов, поэтому имя полка
    // («Postmodern») и тег в «крылышках» нужно привести к одному виду.
    const candidates = await resolveClanQueryCandidates(query);
    if (!skipCache && candidates.length > 1) {
        try {
            const cached = await readFreshWithStale(candidates, limit);
            if (cached.games.length > 0) {
                return { tag: cached.tag || candidates[1] || query, games: cached.games, fromCache: true };
            }
        } catch (e) {
            console.error('Чтение кэша реплеев (по названию полка):', e.message);
        }
    }

    // 2. Сайт warthunder.com (cookie) + локальный парсер .wrpl (без wtapi.dev)
    // Список клановых боёв берём общий (как в seshb0y/Bots), затем фильтруем по полку из кэша.
    // Также дозаполняем недавние неполные бои (когда Gaijin ещё не выложил results/технику).
    if (process.env.WT_COOKIE || process.env.WT_REPLAY_COOKIE) {
        try {
            await ingestClanBattlesOnce({ pages: Math.max(1, Math.min(5, Math.ceil((Number(limit) || 12) / 10))), queryHint: query });
        } catch (e) {
            if (e?.message !== 'NO_WT_COOKIE') {
                console.error('Сайт warthunder.com (replays) error:', e?.message || e);
            }
        }
    }

    // После попытки обновления с сайта — читаем кэш снова (с учётом новых боёв)
    try {
        const refreshed = await readFreshWithStale(candidates, limit);
        if (refreshed.games.length > 0) {
            return { tag: refreshed.tag || candidates[1] || query, games: refreshed.games, fromCache: false, source: 'wrpl' };
        }
    } catch (e) {
        console.error('Чтение кэша реплеев (после обновления):', e.message);
    }

    // 3. Нет свежих — отдаём устаревший кэш, если он есть (всё ещё без wtapi)
    try {
        const stale = await readCachedForCandidates(candidates, limit, true);
        if (stale.games.length > 0) {
            return { tag: stale.tag || candidates[1] || query, games: stale.games, fromCache: true, stale: true };
        }
    } catch { /* ignore */ }

    return { tag: candidates[1] || null, games: [] };
}

// ---- Состав эскадры с очками (через сайт warthunder.com, без wtapi.dev) ----
async function getSquadronWTApi(regimentName) {
    const trimmed = String(regimentName || '').trim();
    if (!trimmed) return null;

    // 1) пытаемся как имя/slug клана
    let info = await fetchClanInfoByName(trimmed);
    // 2) если передан тег — пробуем найти имя через лидерборд сайта и запросить claninfo по имени
    if (!info) {
        const found = await findClanByTag(trimmed).catch(() => null);
        if (found?.name) {
            info = await fetchClanInfoByName(found.name);
            if (info && !info.tag) info.tag = found.tag || info.tag || null;
            if (info && !info.name) info.name = found.name;
        }
    }
    if (!info || !Array.isArray(info.members) || info.members.length === 0) return null;

    const members = info.members.map(m => ({
        name: m.name,
        uid: m.uid ? String(m.uid) : null,
        points: Number(m.points || 0),
    }));
    const totalPoints = info.totalPoints != null
        ? Number(info.totalPoints)
        : members.reduce((sum, m) => sum + (m.points || 0), 0);

    return {
        name: info.name || trimmed,
        tag: info.tag || null,
        members,
        totalPoints,
    };
}

// ============================================================
// Чат боя — только из локального парсера .wrpl. Не обращаемся к WTApi.
// ============================================================
const REPLAY_CHAT_CACHE_LIMIT = 150;
const replayChatCache = new Map(); // sessionId → { sessionId, chat, players }

/**
 * Возвращает чат боя и карту uid → ник/команда.
 * Данные всегда извлекаются из .wrpl с CDN War Thunder.
 * @param {string|number} sessionId  десятичный id реплея
 * @param {{ skipCache?: boolean }} [options]
 * @returns {Promise<{ sessionId: string, chat: Array<{uid:string,type:string,message:string,time:number}>, players: Object }>}
 */
async function fetchReplayChat(sessionId, options = {}) {
    const id = String(sessionId ?? '').trim();
    const empty = { sessionId: id, chat: [], players: {} };
    if (!id) return empty;
    if (!options.skipCache && replayChatCache.has(id)) return replayChatCache.get(id);

    try {
        const local = await fetchReplayChatFromWrpl(id, options);
        if (local && !local.error) {
            const result = {
                sessionId: id,
                chat: Array.isArray(local.chat) ? local.chat : [],
                players: local.players && typeof local.players === 'object' ? local.players : {},
                source: 'wrpl',
            };
            if (!options.skipCache) {
                if (replayChatCache.size >= REPLAY_CHAT_CACHE_LIMIT) {
                    replayChatCache.delete(replayChatCache.keys().next().value);
                }
                replayChatCache.set(id, result);
            }
            return result;
        }
        return { ...empty, error: local?.error || 'no-segments' };
    } catch (error) {
        console.warn('wrpl chat parse failed:', id, error?.message || error);
        return { ...empty, error: error?.message || 'parse-failed' };
    }
}

// ============================================================
// Иконки техники (War Thunder Vehicles API).
// По unitId из реплея берём готовую картинку 512×256.
// Если прямой URL не найден — ищем идентификатор по названию.
// Кэш в памяти + на диске: иконки не меняются, поэтому повторные
// карточки рисуются без сетевых запросов.
// ============================================================
const VEHICLES_API_BASE = 'https://wtvehiclesapi.duckdns.org';
const VEHICLE_UA = 'BeKuT-DiscordBot/1.0';
const VEHICLE_ICON_CACHE_LIMIT = 600;
const VEHICLE_ICON_DIR = path.join(path.dirname(REPLAYS_DIR), 'vehicle-icons');
const VEHICLE_ICON_DISK_LIMIT = 600;
const VEHICLE_ICON_DISK_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const VEHICLE_ICON_PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const vehicleIconCache = new Map(); // ключ → Buffer | null
const vehicleIconDiskMiss = new Set(); // ключи, которых нет на диске (на этот запуск)
let lastVehicleIconPruneAt = 0;

function isPngBuffer(buf) {
    return Boolean(buf && buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47);
}

function vehicleIconDiskPath(key) {
    const hash = crypto.createHash('sha1').update(key).digest('hex');
    return path.join(VEHICLE_ICON_DIR, hash + '.png');
}

async function readVehicleIconFromDisk(key) {
    if (vehicleIconDiskMiss.has(key)) return null;
    try {
        const buffer = await fs.readFile(vehicleIconDiskPath(key));
        if (isPngBuffer(buffer)) return buffer;
    } catch { /* нет файла — скачаем */ }
    vehicleIconDiskMiss.add(key);
    return null;
}

async function writeVehicleIconToDisk(key, buffer) {
    if (!isPngBuffer(buffer)) return;
    try {
        await fs.mkdir(VEHICLE_ICON_DIR, { recursive: true });
        await fs.writeFile(vehicleIconDiskPath(key), buffer);
        vehicleIconDiskMiss.delete(key);
        pruneVehicleIconDisk().catch(() => {});
    } catch { /* диск может быть недоступен для записи */ }
}

// Том на Railway ограничен, поэтому старые иконки тоже подчищаем.
async function pruneVehicleIconDisk() {
    if (Date.now() - lastVehicleIconPruneAt < VEHICLE_ICON_PRUNE_INTERVAL_MS) return;
    lastVehicleIconPruneAt = Date.now();
    let names;
    try {
        names = await fs.readdir(VEHICLE_ICON_DIR);
    } catch {
        return;
    }
    const files = [];
    const now = Date.now();
    for (const name of names) {
        if (!name.endsWith('.png')) continue;
        const file = path.join(VEHICLE_ICON_DIR, name);
        try {
            const stat = await fs.stat(file);
            if (now - stat.mtimeMs > VEHICLE_ICON_DISK_TTL_MS) {
                await fs.unlink(file).catch(() => {});
            } else {
                files.push({ file, mtimeMs: stat.mtimeMs });
            }
        } catch { /* файл уже удалён */ }
    }
    if (files.length <= VEHICLE_ICON_DISK_LIMIT) return;
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (const entry of files.slice(VEHICLE_ICON_DISK_LIMIT)) {
        await fs.unlink(entry.file).catch(() => {});
    }
}

// Запросы к Vehicles API выполняем по очереди: сервер отвечает 429,
// если прилетает много параллельных запросов (16 игроков сразу).
let vehicleQueueTail = Promise.resolve();
const VEHICLE_REQUEST_GAP_MS = 120;

function enqueueVehicleRequest(fn) {
    const run = vehicleQueueTail.then(async () => {
        await new Promise(resolve => setTimeout(resolve, VEHICLE_REQUEST_GAP_MS));
        return fn();
    });
    vehicleQueueTail = run.then(() => {}, () => {});
    return run;
}

async function vehicleGet(url, config) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            return await enqueueVehicleRequest(() => axios.get(url, config));
        } catch (e) {
            lastError = e;
            if (e.response?.status !== 429 || attempt === 2) throw e;
            const retryAfter = Number(e.response.headers?.['retry-after']) || 1;
            await new Promise(resolve => setTimeout(resolve, Math.min(30, Math.max(1, retryAfter)) * 1000));
        }
    }
    throw lastError;
}

async function downloadVehicleImage(identifier) {
    const url = `${VEHICLES_API_BASE}/assets/images/${encodeURIComponent(identifier)}.png`;
    const resp = await vehicleGet(url, {
        responseType: 'arraybuffer',
        timeout: 30000,
        headers: { 'User-Agent': VEHICLE_UA },
    });
    const buf = Buffer.from(resp.data);
    return isPngBuffer(buf) ? buf : null;
}

// «jp_type_90b_camo» → «type 90b camo», «Ra'am Sagol» → «raam sagol»
// (апостроф убираем, а не заменяем пробелом — иначе «ra am» не совпадёт с «raam»)
function vehicleTokens(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/['’`]/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .filter(Boolean);
}

const VEHICLE_COUNTRY_PREFIX = /^(ussr|usa|germ|uk|japan|china|france|italy|sweden|israel|argentina|finland|hungary|romania|canada|australia|south_africa|norway|denmark|netherlands|belgium|poland|czech|turkey|austria|portugal|spain|switzerland|india|korea|latvia|lithuania|estonia|new_zealand)_/;

function vehicleMatchScore(name, identifier) {
    const nameTokens = vehicleTokens(name);
    const idTokens = vehicleTokens(String(identifier || '').replace(VEHICLE_COUNTRY_PREFIX, ''));
    if (!nameTokens.length || !idTokens.length) return 0;
    const idSet = new Set(idTokens);
    const matched = nameTokens.filter(t => idSet.has(t)).length;
    let score = (matched / nameTokens.length) * 100;
    score -= Math.max(0, idTokens.length - nameTokens.length) * 3;
    if (idTokens.slice(0, nameTokens.length).join(' ') === nameTokens.join(' ')) score += 20;
    if (idTokens.join(' ') === nameTokens.join(' ')) score += 40;
    return score;
}

// Полный каталог техники (identifier + нация) — кэш в памяти, ~17 запросов.
// Нужен для автодополнения /техника и как запасной вариант поиска по названию.
const VEHICLE_CATALOG_TTL_MS = 6 * 60 * 60 * 1000;
let vehicleCatalogCache = { at: 0, items: [] };
let vehicleCatalogPromise = null;

async function loadVehicleCatalog() {
    if (
        vehicleCatalogCache.items.length &&
        Date.now() - vehicleCatalogCache.at < VEHICLE_CATALOG_TTL_MS
    ) {
        return vehicleCatalogCache.items;
    }
    if (vehicleCatalogPromise) return vehicleCatalogPromise;

    vehicleCatalogPromise = (async () => {
        const items = [];
        for (let page = 0; page < 40; page++) {
            const resp = await vehicleGet(`${VEHICLES_API_BASE}/api/vehicles`, {
                params: { limit: 200, page },
                timeout: 90000,
                headers: { 'User-Agent': VEHICLE_UA },
            });
            const list = Array.isArray(resp.data) ? resp.data : [];
            for (const vehicle of list) {
                if (!vehicle?.identifier) continue;
                items.push({
                    identifier: String(vehicle.identifier),
                    country: String(vehicle.country || ''),
                    type: String(vehicle.vehicle_type || ''),
                });
            }
            if (list.length < 200) break;
        }
        if (items.length) vehicleCatalogCache = { at: Date.now(), items };
        return items;
    })()
        .catch(e => {
            console.warn('Vehicles API catalog error:', e.response?.status || e.code, e.message);
            return vehicleCatalogCache.items;
        })
        .finally(() => { vehicleCatalogPromise = null; });

    return vehicleCatalogPromise;
}

async function findVehicleIdentifierByList(vehicleName) {
    const catalog = await loadVehicleCatalog();
    let best = null;
    let bestScore = 0;
    for (const vehicle of catalog) {
        const score = vehicleMatchScore(vehicleName, vehicle.identifier);
        if (score > bestScore) {
            bestScore = score;
            best = vehicle.identifier;
        }
    }
    return bestScore >= 40 ? best : null;
}

async function searchVehicleIdentifier(vehicleName) {
    const name = String(vehicleName || '').trim();
    if (!name) return null;
    try {
        const resp = await vehicleGet(
            `${VEHICLES_API_BASE}/api/vehicles/search/${encodeURIComponent(name)}`,
            { timeout: 30000, headers: { 'User-Agent': VEHICLE_UA } }
        );
        const list = Array.isArray(resp.data) ? resp.data : [];
        let best = null;
        let bestScore = 0;
        for (const identifier of list) {
            const score = vehicleMatchScore(name, identifier);
            if (score > bestScore) {
                bestScore = score;
                best = identifier;
            }
        }
        return bestScore >= 40 ? best : (list[0] || null);
    } catch (e) {
        if (e.response?.status !== 404) {
            console.warn('Vehicles API search error:', e.response?.status || e.code, e.message);
        }
        return null;
    }
}

/**
 * Возвращает PNG-буфер иконки техники (512×256) или null.
 * Сначала пробуем прямой unitId из реплея, потом поиск по названию.
 */
async function fetchVehicleIcon(unitId, vehicleName = '') {
    const id = String(unitId || '').trim();
    const name = String(vehicleName || '').trim();
    const key = id ? `id:${id}` : `name:${name}`;
    if (!id && !name) return null;
    if (vehicleIconCache.has(key)) return vehicleIconCache.get(key);

    // 1) Локальный диск: повторные иконки не требуют сети.
    let buffer = await readVehicleIconFromDisk(key);

    // 2) Сеть: сначала прямой unitId, затем поиск по названию.
    if (!buffer && id) {
        try {
            buffer = await downloadVehicleImage(id);
        } catch (e) {
            if (e.response?.status !== 404) {
                console.warn('Vehicle icon error:', id, e.response?.status || e.code);
            }
        }
    }
    if (!buffer && name) {
        let found = await searchVehicleIdentifier(name);
        if (!found) found = await findVehicleIdentifierByList(name);
        if (found) {
            try {
                buffer = await downloadVehicleImage(found);
            } catch { /* нет иконки — будет заглушка */ }
        }
    }

    if (buffer) await writeVehicleIconToDisk(key, buffer);

    if (vehicleIconCache.size >= VEHICLE_ICON_CACHE_LIMIT) {
        const oldest = vehicleIconCache.keys().next().value;
        if (oldest !== undefined) vehicleIconCache.delete(oldest);
    }
    vehicleIconCache.set(key, buffer);
    return buffer;
}

// ============================================================
// Боевой рейтинг техники (для правой колонки карточки состава).
// Данные берём из того же Vehicles API, кэшируем в памяти: BR меняется
// только с патчами, а на один бой приходится несколько десятков машин.
// ============================================================
const vehicleBrCache = new Map(); // unitId -> { br: number|null, at: number }
const VEHICLE_BR_MISS_TTL_MS = 6 * 60 * 60 * 1000;
let vehicleBrApiDownUntil = 0;

async function fetchVehicleBR(unitId) {
    const id = String(unitId || '').trim();
    if (!id) return null;
    const cached = vehicleBrCache.get(id);
    if (cached && (cached.br !== null || Date.now() - cached.at < VEHICLE_BR_MISS_TTL_MS)) {
        return cached.br;
    }

    try {
        const resp = await vehicleGet(`${VEHICLES_API_BASE}/api/vehicles/${encodeURIComponent(id)}`, {
            timeout: 12000,
            headers: { 'User-Agent': VEHICLE_UA },
        });
        const data = resp.data || {};
        const value = Number(data.realistic_ground_br ?? data.realistic_br);
        const br = Number.isFinite(value) && value > 0 ? value : null;
        vehicleBrCache.set(id, { br, at: Date.now() });
        return br;
    } catch (e) {
        if (e.response?.status === 404) {
            // Машины нет в справочнике — запоминаем, чтобы не дёргать API снова.
            vehicleBrCache.set(id, { br: null, at: Date.now() });
            return null;
        }
        // Сеть/5xx/429: не кэшируем надолго — при следующем запросе попробуем снова.
        console.warn('Vehicle BR error:', id, e.response?.status || e.code);
        throw e;
    }
}

/**
 * Возвращает Map<unitId, BR> для списка техники.
 * Ошибки/неизвестные машины просто не попадают в Map — карточка покажет «—».
 */
export async function getVehicleBRs(unitIds) {
    const result = new Map();
    const ids = [...new Set((Array.isArray(unitIds) ? unitIds : [])
        .map(id => String(id || '').trim())
        .filter(Boolean))].slice(0, 120);
    if (!ids.length) return result;
    if (Date.now() < vehicleBrApiDownUntil) return result;

    const missing = [];
    for (const id of ids) {
        const cached = vehicleBrCache.get(id);
        if (cached && (cached.br !== null || Date.now() - cached.at < VEHICLE_BR_MISS_TTL_MS)) {
            if (cached.br !== null) result.set(id, cached.br);
        } else {
            missing.push(id);
        }
    }

    let failures = 0;
    const queue = [...missing];
    // Общий бюджет: даже если Vehicles API «завис» на 12-секундных таймаутах,
    // не заставляем пользователя ждать минуты — отдаём то, что успели.
    const deadline = Date.now() + 12 * 1000;
    const worker = async () => {
        while (queue.length && Date.now() < deadline) {
            const id = queue.shift();
            try {
                const br = await fetchVehicleBR(id);
                if (br !== null) result.set(id, br);
            } catch {
                failures += 1;
            }
        }
    };
    // Два воркера: Vehicles API отвечает 429 на пачку параллельных запросов.
    let budgetTimer = null;
    await Promise.race([
        Promise.all([worker(), worker()]),
        new Promise(resolve => { budgetTimer = setTimeout(resolve, 12 * 1000); }),
    ]);
    if (budgetTimer) clearTimeout(budgetTimer);

    if (missing.length && failures >= missing.length) {
        // API целиком недоступен — не тормозим следующие команды.
        vehicleBrApiDownUntil = Date.now() + 10 * 60 * 1000;
    }
    return result;
}

// ==================== Фоновый ingest/наблюдатель реплеев (без wtapi.dev) ====================
// Периодически опрашивает список клановых боёв с warthunder.com (нужен WT_COOKIE),
// парсит новые .wrpl в кэш и дозаполняет недавние неполные бои, когда Gaijin выкладывает results.
let replayIngestBusy = false;
let replayIngestTimer = null;

function isSqbIngestWindow(nowSec = Math.floor(Date.now() / 1000)) {
    const r = getSqbSessionRange(nowSec);
    if (!r) return false;
    const graceAfter = 90 * 60; // активный опрос ещё 90 мин после конца сессии
    return nowSec >= r.fromTs && nowSec <= r.toTs + graceAfter;
}

function collectIngestTags(game, existing) {
    return [...new Set([
        ...(Array.isArray(game?._clanTags) ? game._clanTags : []),
        game?.match?.winning_squadron, game?.match?.losing_squadron,
        game?.match?.winner_tag, game?.match?.loser_tag,
        existing?.clanTag, ...(existing?.tagKeys || []),
    ].filter(Boolean))];
}

async function performClanBattlesIngest({ pages = 3, backfill = true, listNew = true } = {}) {
    if (!(process.env.WT_COOKIE || process.env.WT_REPLAY_COOKIE)) {
        throw new Error('NO_WT_COOKIE');
    }
    await pruneReplayPartCache().catch(() => {});
    const nowSec = Math.floor(Date.now() / 1000);
    const seen = new Set();
    let fetched = 0, parsed = 0, updated = 0, failed = 0;

    let entries = await listAllCachedReplayEntries().catch(() => []);
    const bySid = new Map(entries.map(e => [String(e.payload?.game?.sessionId), e.payload]));

    // 1) Новые/недавние бои из общего списка клановых боёв (как у seshb0y/Bots)
    if (listNew) {
        for (let page = 1; page <= Math.max(1, Math.min(10, pages)); page++) {
            let data;
            try {
                data = await listClanBattles({ limit: 10, page });
            } catch (e) {
                if (e?.message === 'WT_COOKIE_EXPIRED' || e?.message === 'NO_WT_COOKIE') throw e;
                failed++;
                break;
            }
            const batch = Array.isArray(data?.items) ? data.items : [];
            if (!batch.length) break;
            fetched += batch.length;

            for (const it of batch) {
                const sid = String(it.sessionId ?? it.session_id ?? it.sessionIdHex ?? it.session_id_hex ?? it.id ?? '').trim();
                if (!sid || seen.has(sid)) continue;
                seen.add(sid);
                // Живой бой ещё без результатов — дождёмся isCompleted в следующем опросе.
                if (it.isCompleted === false) continue;

                const existing = bySid.get(sid) || null;
                if (existing && isReplayComplete(existing.game)) continue;
                const endTs = Number(existing?.game?.endtime_unix || it.endTime || it.endtime_unix || it.startTime || 0);
                if (existing && endTs && (nowSec - endTs) > 6 * 60 * 60) continue;

                try {
                    const game = await parseReplayToGame(sid, {
                        item: it,
                        existing,
                        partsCount: it.partsCount ?? existing?._partsCount,
                    });
                    if (!game) continue;
                    const complete = isReplayComplete(game);
                    const existingComplete = Boolean(existing && isReplayComplete(existing.game));
                    const existingPlayers = (existing?.game?.match?.winning_team?.players?.length || 0) + (existing?.game?.match?.losing_team?.players?.length || 0);
                    const newPlayers = (game?.match?.winning_team?.players?.length || 0) + (game?.match?.losing_team?.players?.length || 0);
                    // не перетирать полные/лучшие данные неполными или пустыми
                    if (existingComplete && !complete) continue;
                    if (existing && existingPlayers > 0 && newPlayers === 0) continue;
                    const tags = collectIngestTags(game, existing);
                    const primary = complete
                        ? (game.match?.winning_squadron || game.match?.losing_squadron || game.match?.winner_tag || tags[0] || null)
                        : (tags[0] || null);
                    await saveReplaysToCache(primary, [game], tags);
                    if (existing) updated++; else parsed++;
                } catch {
                    failed++;
                    /* пропускаем, попробуем позже */
                }
            }
            if (batch.length < 10) break;
        }
    }

    // 2) Backfill: дозаполнение недавних неполных боёв из кэша (retry, пока .wrpl/results не готовы)
    if (backfill) {
        entries = await listAllCachedReplayEntries().catch(() => []);
        const incomplete = entries
            .map(e => e.payload)
            .filter(p => p?.game?.sessionId)
            .filter(p => !isReplayComplete(p.game))
            .filter(p => {
                const endTs = Number(p.game?.endtime_unix || p.game?.timestamp || 0);
                return endTs > 0 && (nowSec - endTs) <= 6 * 60 * 60; // до 6 часов
            })
            .sort((a, b) => (b.game?.endtime_unix || 0) - (a.game?.endtime_unix || 0))
            .slice(0, 30);

        for (const p of incomplete) {
            const sid = String(p.game.sessionId);
            if (seen.has(sid)) continue;
            seen.add(sid);
            try {
                const game = await parseReplayToGame(sid, {
                    existing: p.game,
                    partsCount: p.game._partsCount,
                });
                if (!game) continue;
                const complete = isReplayComplete(game);
                const existingPlayers = (p.game?.match?.winning_team?.players?.length || 0) + (p.game?.match?.losing_team?.players?.length || 0);
                const newPlayers = (game?.match?.winning_team?.players?.length || 0) + (game?.match?.losing_team?.players?.length || 0);
                if (!complete && isReplayComplete(p.game)) continue;
                if (existingPlayers > 0 && newPlayers === 0) continue;
                const tags = collectIngestTags(game, p);
                const primary = complete
                    ? (game.match?.winning_squadron || game.match?.losing_squadron || game.match?.winner_tag || tags[0] || null)
                    : (tags[0] || null);
                await saveReplaysToCache(primary, [game], tags);
                if (complete) updated++;
            } catch {
                failed++;
                /* retry later */
            }
        }
    }

    return { fetched, parsed, updated, failed };
}

let replayIngestInflight = null;
const replayIngestStatus = {
    running: false,
    lastStartedAt: 0,
    lastFinishedAt: 0,
    lastResult: null,
    lastError: null,
};

// Опросы от watcher, /реплей и автопостинга используют один список боёв.
// Сериализуем проходы, чтобы параллельные запросы не скачивали и не писали
// одни и те же сегменты .wrpl одновременно.
async function ingestClanBattlesOnce(options = {}) {
    if (replayIngestInflight) return replayIngestInflight;

    replayIngestStatus.running = true;
    replayIngestStatus.lastStartedAt = Date.now();
    replayIngestStatus.lastError = null;
    const task = performClanBattlesIngest(options);
    replayIngestInflight = task;

    try {
        const result = await task;
        replayIngestStatus.lastResult = { ...result };
        replayIngestStatus.lastFinishedAt = Date.now();
        return result;
    } catch (error) {
        replayIngestStatus.lastError = error?.message === 'WT_COOKIE_EXPIRED'
            ? 'WT_COOKIE_EXPIRED'
            : error?.message === 'NO_WT_COOKIE'
                ? 'NO_WT_COOKIE'
                : 'INGEST_FAILED';
        replayIngestStatus.lastFinishedAt = Date.now();
        throw error;
    } finally {
        if (replayIngestInflight === task) replayIngestInflight = null;
        replayIngestStatus.running = false;
    }
}

export function getReplayIngestStatus() {
    return {
        enabled: Boolean(process.env.WT_COOKIE || process.env.WT_REPLAY_COOKIE),
        running: replayIngestStatus.running,
        lastStartedAt: replayIngestStatus.lastStartedAt,
        lastFinishedAt: replayIngestStatus.lastFinishedAt,
        lastResult: replayIngestStatus.lastResult ? { ...replayIngestStatus.lastResult } : null,
        lastError: replayIngestStatus.lastError,
    };
}

async function runReplayIngestTick(reason = 'tick') {
    if (replayIngestBusy) return;
    if (!(process.env.WT_COOKIE || process.env.WT_REPLAY_COOKIE)) return;
    const active = isSqbIngestWindow();
    replayIngestBusy = true;
    try {
        // В окне сессии — активно опрашиваем список новых боёв + backfill.
        // Вне окна — продолжаем backfill недавних неполных (как у seshb0y: ретраим, пока .wrpl/results не готовы).
        const res = await ingestClanBattlesOnce({
            pages: active ? 5 : 0,
            backfill: true,
            listNew: active,
        });
        if (res.parsed || res.updated || res.failed) {
            console.log(`🛰️ Replay ingest (${reason}): fetched=${res.fetched} new=${res.parsed} updated=${res.updated} failed=${res.failed}${active ? '' : ' (backfill-only)'}`);
        }
    } catch (e) {
        if (e?.message === 'WT_COOKIE_EXPIRED') {
            console.warn('Replay ingest: cookie War Thunder истекла; обновите WT_COOKIE/WT_REPLAY_COOKIE');
        } else if (e?.message !== 'NO_WT_COOKIE') {
            console.error('Replay ingest error:', e?.message || e);
        }
    } finally {
        replayIngestBusy = false;
    }
}

function startReplayIngestWatcher() {
    if (replayIngestTimer) return;
    const intervalMs = Math.max(60, Number(process.env.REPLAY_INGEST_INTERVAL_SEC) || 120) * 1000;
    if (!(process.env.WT_COOKIE || process.env.WT_REPLAY_COOKIE)) {
        console.warn('🛰️ Replay ingest: задайте WT_COOKIE или WT_REPLAY_COOKIE, чтобы автоматически получать новые бои.');
    }
    // Чистим кэш .wrpl сразу на старте, независимо от наличия WT_COOKIE.
    pruneReplayPartCache(true).catch(() => {});
    // И дополнительно раз в 10 минут — на случай, если ingest не запускается.
    const cleanupTimer = setInterval(() => { pruneReplayPartCache().catch(() => {}); }, 10 * 60 * 1000);
    cleanupTimer.unref?.();
    setTimeout(() => { runReplayIngestTick('startup').catch(() => {}); }, 30 * 1000);
    replayIngestTimer = setInterval(() => { runReplayIngestTick('interval').catch(() => {}); }, intervalMs);
    replayIngestTimer.unref?.();
    console.log(`🛰️ Replay ingest watcher запущен (каждые ${Math.round(intervalMs / 1000)}с, опрос в окнах ПБ + backfill неполных)`);
}

// ---- Рендер карты боя (реальная миникарта + маршруты игроков) ----
// Возвращает WebP-буфер или null, если бой ещё не проиндексирован WTApi.
export async function renderReplayHeatmap({
    sessionId,
    mapType = 'ground',
    playerConfigs = {},
    resizeTo = 1280,
} = {}) {
    const id = String(sessionId || '').trim();
    if (!WTAPI_KEY || !id) return null;

    const body = {
        decimal_id: id,
        map_type: mapType === 'air' ? 'air' : 'ground',
        resize_to: Math.max(256, Math.min(4096, Number(resizeTo) || 1280)),
        path_width: 3.2,
        outline_width: 1.8,
        draw_kill_lines: false,
        aircraft_icon_pct: 0,
        draw_skulls: false,
        draw_end: false,
        shade_pct: 0,
        draw_cap_point: false,
        player_configs: playerConfigs,
    };

    try {
        const resp = await axios.post(`${WTAPI_RENDER_BASE}/v1/render/heatmap`, body, {
            responseType: 'arraybuffer',
            timeout: Number(process.env.REPLAY_HEATMAP_TIMEOUT_MS) || 20000,
            headers: wtapiHeaders({ 'Content-Type': 'application/json' }),
            validateStatus: () => true,
            maxBodyLength: Infinity,
        });
        if (resp.status !== 200) {
            if (process.env.REPLAY_VIDEO_DEBUG) {
                const text = Buffer.from(resp.data || '').toString('utf8').slice(0, 300);
                console.warn('[heatmap]', resp.status, text);
            }
            return null;
        }
        const buffer = Buffer.from(resp.data);
        return buffer.length > 1024 ? buffer : null;
    } catch (error) {
        if (process.env.REPLAY_VIDEO_DEBUG) console.warn('[heatmap]', error.message);
        return null;
    }
}

export { PAWJOB_BASE, getRegimentPlayersWTApi, getRegimentFullNameWTApi, wtapiHeaders, getPlayerProfile, getPlayerProfiles, loadVehicleCatalog as getVehicleCatalog, searchPlayersByNick, findPlayerByNick, searchRegimentWTApi, getRegimentReplayGames, getRegimentReplayGames as getRegimentGamesWTApi, getRegimentReplayGames as getRegimentGamesWS, getCachedGamesForClans, getSquadronWTApi, getRegimentDayStatsWTApi, getRegimentSessionStatsWTApi, getSqbSessionRange, clearReplayCache, getKnownClanTags, REPLAYS_DIR, fetchReplayChat, fetchVehicleIcon, getSquadronLeaderboard, getSquadronDetails, getSquadronByQuery, getSquadronStats, getSquadronPlayerVehicles, ingestClanBattlesOnce, startReplayIngestWatcher, isReplayComplete };

// Заголовки для запросов к WTApi (обход Cloudflare + авторизация)
function wtapiHeaders(extra = {}) {
    return {
        'Authorization': 'Bearer ' + WTAPI_KEY,
        'Accept': 'application/json',
        'Cookie': 'cf_clearance=' + WTAPI_CF_CLEARANCE,
        'User-Agent': UA,
        'Referer': 'https://wtapi.dev/',
        'Origin': 'https://wtapi.dev',
        ...extra,
    };
}

// ---- Состав полка через WTApi liderboard + clan ----
// Суммарные очки полка берутся из leaderboard (astat.dr_era5_hist),
// список участников с личными очками — из clan endpoint.
async function getRegimentPlayersWTApi(regimentName) {
    if (!WTAPI_KEY) return null;
    const trimmed = regimentName.trim();
    const trimmedLower = trimmed.toLowerCase();

    // 1. Находим эскадрилью в лидерборде и берём общие очки полка
    let found = null;
    for (let start = 0; start < 800; start += 200) {
        try {
            const resp = await axios.post(`${WTAPI_BASE}/v1/game/leaderboard`, {}, {
                timeout: 20000,
                headers: wtapiHeaders({
                    count: '200',
                    start: String(start),
                    short: 'true',
                })
            });
            const clans = resp.data || [];
            found = clans.find(c =>
                c.tagl === trimmedLower ||
                c.tag === trimmed ||
                c.namel === trimmedLower ||
                c.name === trimmed
            );
            if (found) break;
        } catch (e) {
            const status = e.response?.status || e.code;
            if (status !== 404) {
                console.error('WTApi leaderboard search error:', status, e.message);
            }
            break;
        }
    }

    if (!found) return null;

    // Суммарные очки полка из лидерборда (текущий сезон, эра 5, исторические бои)
    const totalPoints = found.astat?.dr_era5_hist !== undefined
        ? Number(found.astat.dr_era5_hist)
        : 0;

    // Место среди всех полков: WTApi отдаёт pos с нуля (0 — первое место)
    const place = Number.isFinite(Number(found.pos)) ? Number(found.pos) + 1 : null;
    // Количество людей в полку — из лидерборда (точное), иначе посчитаем список
    const membersCount = Number(found.members_cnt) || null;

    // 2. Список участников с личными очками — через clan endpoint
    let members = [];
    for (const headerName of ['name', 'tag']) {
        try {
            const resp = await axios.post(
                `${WTAPI_BASE}/v1/game/clan`,
                {},
                {
                    timeout: 20000,
                    headers: wtapiHeaders({ [headerName]: trimmed }),
                }
            );
            const data = resp.data;
            if (!data || !data.name) continue;

            const memberRatings = data.member_ratings || {};
            members = (data.members || [])
                .filter((m) => m && m.nick)
                .map((m) => {
                    const rating = memberRatings[m.uid];
                    const points = rating && rating.dr_era5_hist ? Number(rating.dr_era5_hist) : 0;
                    return {
                        name: m.nick,
                        uid: m.uid ? String(m.uid) : null,
                        points: points,
                    };
                });

            if (members.length > 0) break;
        } catch (e) {
            const status = e.response?.status || e.code;
            if (status !== 404) {
                console.error('WTApi clan error:', status, e.message);
            }
            continue;
        }
    }

    return {
        name: found.name,
        tag: found.tag || null,
        members,
        totalPoints,
        place,
        membersCount: membersCount || members.length,
    };
}

// ============================================================
// ЛИДЕРБОРД ПОЛКОВ, КАРТОЧКА ПОЛКА И СТАТИСТИКА ЕГО ИГРОКОВ
// ============================================================
// Источник — открытый WTApi (Spectra). Лидерборд отдаёт максимум 200 полков
// за запрос (start 0..799), поэтому кэшируем все 800 и фильтруем локально.
const SQUAD_LB_TTL = 5 * 60 * 1000;
const SQUAD_CARD_TTL = 10 * 60 * 1000;
const PLAYER_STATS_TTL = 30 * 60 * 1000;
const SQUAD_STATS_TTL = 30 * 60 * 1000;
// Реплеи всего сезона по одному полку тяжёлые — кэшируем надолго в памяти.
const SQUAD_SEASON_GAMES_TTL = 10 * 60 * 1000;
const SQUAD_SEASON_GAMES_MAX_PAGES = 30;

const squadronLeaderboardCache = { at: 0, rows: [] };
const squadronCardCache = new Map();
const playerStatsCache = new Map();
const playerStatsInflight = new Map();
const squadronStatsCache = new Map();
const squadronSeasonGamesCache = new Map();

function wtNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

// В описаниях полков WTApi использует <color=...>, <b> и <br>.
function stripWtMarkup(value) {
    return String(value || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/(?:b|i|u|color)>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function mapClanMemberRole(code) {
    const value = Number(code);
    if (value === 1) return { code: value, label: 'Командир' };
    if (value === 2) return { code: value, label: 'Офицер' };
    return { code: Number.isFinite(value) ? value : 0, label: 'Участник' };
}

function mapSquadronRow(clan) {
    const rank = Number(clan?.pos);
    return {
        id: String(clan?._id || ''),
        rank: Number.isFinite(rank) ? rank + 1 : null,
        name: String(clan?.name || ''),
        tag: String(clan?.tag || ''),
        tagLower: String(clan?.tagl || ''),
        region: stripWtMarkup(clan?.region || clan?.regionl || ''),
        members: wtNumber(clan?.members_cnt),
        points: wtNumber(clan?.astat?.dr_era5_hist),
        createdAt: clan?.cdate ? wtNumber(clan.cdate) * 1000 : null,
    };
}

function cloneRow(row) {
    return row ? { ...row } : null;
}

// Все 800 полков лидерборда одним снимком (4 страницы по 200).
async function getSquadronLeaderboard(force = false) {
    const now = Date.now();
    if (!force && squadronLeaderboardCache.rows.length && now - squadronLeaderboardCache.at < SQUAD_LB_TTL) {
        return {
            rows: squadronLeaderboardCache.rows.map(cloneRow),
            updatedAt: squadronLeaderboardCache.at,
            cached: true,
        };
    }

    const starts = [0, 200, 400, 600];
    const pages = await Promise.allSettled(starts.map(start =>
        axios.post(`${WTAPI_BASE}/v1/game/leaderboard`, {}, {
            timeout: 25000,
            headers: wtapiHeaders({
                count: '200',
                start: String(start),
                short: 'true',
            }),
        })
    ));

    const seen = new Set();
    const rows = [];
    let failed = 0;
    for (const page of pages) {
        if (page.status !== 'fulfilled') {
            failed += 1;
            continue;
        }
        const list = Array.isArray(page.value.data) ? page.value.data : [];
        for (const clan of list) {
            const row = mapSquadronRow(clan);
            if (!row.id || seen.has(row.id)) continue;
            seen.add(row.id);
            rows.push(row);
        }
    }

    if (!rows.length) {
        const reason = pages.find(p => p.status === 'rejected')?.reason;
        throw new Error(`WTApi leaderboard unavailable${reason ? `: ${reason.message}` : ''}`);
    }

    rows.sort((a, b) => (a.rank || 9999) - (b.rank || 9999));
    squadronLeaderboardCache.rows = rows;
    squadronLeaderboardCache.at = now;
    return {
        rows: rows.map(cloneRow),
        updatedAt: now,
        cached: false,
        partial: failed > 0,
    };
}

function findRowInLeaderboard(rows, { id, query } = {}) {
    const idText = id === undefined || id === null ? '' : String(id);
    const needle = String(query || '').trim().toLowerCase();
    const needleTag = stripTagDecor(needle).toLowerCase();
    return rows.find(row => {
        if (idText && row.id === idText) return true;
        if (!needle) return false;
        return row.tagLower === needle ||
            row.name.toLowerCase() === needle ||
            stripTagDecor(row.tag).toLowerCase() === needleTag;
    }) || null;
}

async function findSquadronRow(identifier) {
    try {
        const { rows } = await getSquadronLeaderboard();
        const isId = /^\d+$/.test(String(identifier || '').trim());
        return findRowInLeaderboard(rows, isId ? { id: identifier } : { query: identifier });
    } catch (error) {
        console.error('WTApi squadron lookup error:', error.message);
        return null;
    }
}

async function fetchClanCard(identifier) {
    const text = String(identifier || '').trim();
    if (!text) return null;
    const isId = /^\d+$/.test(text);
    const attempts = isId
        ? [{ id: text }, { name: text }, { tag: text }]
        : [{ name: text }, { tag: text }, { id: text }];

    for (const headers of attempts) {
        try {
            const resp = await axios.post(`${WTAPI_BASE}/v1/game/clan`, {}, {
                timeout: 25000,
                headers: wtapiHeaders(headers),
            });
            const data = resp.data;
            if (data && data.name) return data;
        } catch (error) {
            const status = error.response?.status;
            if (status && status !== 404) {
                // 429/5xx — нет смысла перебирать остальные заголовки
                if (status !== 400) throw error;
            }
        }
    }
    return null;
}

// Текущий сезон полковых боёв. WTApi отдаёт его в карточке полка:
// clanSeasonRatingRewards = { seasonId, seasonStartTimestamp, seasonEndTimestamp, numInYear }.
function mapSquadronSeason(clan) {
    const raw = clan?.clanSeasonRatingRewards;
    const startTs = Number(raw?.seasonStartTimestamp);
    const endTs = Number(raw?.seasonEndTimestamp);
    if (!Number.isFinite(startTs) || startTs <= 0) return null;
    return {
        id: Number(raw?.seasonId) || null,
        numInYear: Number(raw?.numInYear) || null,
        startTs,
        endTs: Number.isFinite(endTs) && endTs > startTs ? endTs : null,
    };
}

function buildSquadronDetails(clan, row) {
    const memberRatings = clan?.member_ratings || {};
    const members = (Array.isArray(clan?.members) ? clan.members : [])
        .filter(member => member && (member.nick || member.uid))
        .map(member => {
            const rating = memberRatings[member.uid] || {};
            const role = mapClanMemberRole(member.role);
            return {
                uid: String(member.uid || ''),
                nick: String(member.nick || '—'),
                roleCode: role.code,
                role: role.label,
                joinedAt: member.date ? wtNumber(member.date) * 1000 : null,
                maxRank: wtNumber(member.max_unit_rank),
                points: wtNumber(rating.dr_era5_hist),
            };
        })
        .sort((a, b) => b.points - a.points || a.nick.localeCompare(b.nick));

    return {
        id: String(clan._id || row?.id || ''),
        name: String(clan.name || row?.name || ''),
        tag: String(clan.tag || row?.tag || ''),
        tagLower: String(clan.tagl || row?.tagLower || stripTagDecor(clan.tag || '').toLowerCase()),
        region: stripWtMarkup(clan.region || row?.region || ''),
        points: wtNumber(clan.astat?.dr_era5_hist ?? row?.points),
        rank: row?.rank || null,
        membersCount: wtNumber(clan.members_cnt) || members.length,
        memberLimit: wtNumber(clan.mlimit) || null,
        createdAt: clan.cdate ? wtNumber(clan.cdate) * 1000 : (row?.createdAt || null),
        description: stripWtMarkup(clan.desc || ''),
        slogan: stripWtMarkup(clan.slogan || ''),
        season: mapSquadronSeason(clan),
        members,
        updatedAt: Date.now(),
    };
}

// Карточка полка по id, тегу или названию.
async function getSquadronDetails(identifier, { force = false } = {}) {
    const text = String(identifier || '').trim();
    if (!text) return null;
    const cacheKey = text.toLowerCase();
    const cached = squadronCardCache.get(cacheKey);
    if (!force && cached && Date.now() - cached.at < SQUAD_CARD_TTL) {
        return { ...cached.data, members: cached.data.members.map(m => ({ ...m })) };
    }

    const row = await findSquadronRow(text);
    // Если полк найден в лидерборде — тянем карточку по точному id,
    // это надёжнее поиска по названию/тегу.
    let clan = await fetchClanCard(row?.id || text);
    if (!clan && row?.id) clan = await fetchClanCard(text);
    if (!clan) return null;

    const data = buildSquadronDetails(clan, row);
    const now = Date.now();
    squadronCardCache.set(cacheKey, { at: now, data });
    if (data.id) squadronCardCache.set(data.id.toLowerCase(), { at: now, data });
    return { ...data, members: data.members.map(m => ({ ...m })) };
}

async function getSquadronByQuery(query, options = {}) {
    const row = await findSquadronRow(query);
    if (row) return getSquadronDetails(row.id, options);
    return getSquadronDetails(query, options);
}

function extractProfileStats(profile) {
    const lb = profile?.leaderboard || {};
    const modes = ['arcade', 'historical', 'simulation'];
    let battles = 0;
    let wins = 0;
    let kills = 0;
    let deaths = 0;
    let airKills = 0;
    let groundKills = 0;
    let navalKills = 0;

    for (const mode of modes) {
        const total = lb[mode]?.value_total || {};
        const value = key => wtNumber(total[key]?.value_total);
        battles += value('finalSessionCounter');
        wins += value('each_player_victories');
        deaths += value('deaths');
        const air = value('air_kills');
        const ground = value('ground_kills');
        const naval = value('naval_kills');
        airKills += air;
        groundKills += ground;
        navalKills += naval;
        kills += air + ground + naval;
    }

    return {
        uid: String(profile?.userid || ''),
        nick: String(profile?.nick || '—'),
        clanTag: profile?.clanTag || null,
        clanName: profile?.clanName || null,
        registeredAt: profile?.registerDay ? wtNumber(profile.registerDay) * 1000 : null,
        lastBattleAt: profile?.lastDay ? wtNumber(profile.lastDay) * 1000 : null,
        battles,
        wins,
        kills,
        deaths,
        airKills,
        groundKills,
        navalKills,
        winRate: battles > 0 ? wins / battles : null,
        kd: deaths > 0 ? kills / deaths : (kills > 0 ? kills : null),
    };
}

async function fetchProfileChunk(uids) {
    const resp = await axios.post(`${WTAPI_BASE}/v1/game/profile`, uids, {
        timeout: 30000,
        headers: wtapiHeaders(),
    });
    return Array.isArray(resp.data) ? resp.data : [];
}

async function runWithConcurrency(tasks, limit) {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
        while (cursor < tasks.length) {
            const index = cursor++;
            try {
                await tasks[index]();
            } catch {
                /* отдельный чанк не должен ронять весь расчёт */
            }
        }
    });
    await Promise.all(workers);
}

// Пакетная статистика игроков: профили по 5 id, не больше 4 запросов сразу.
async function getPlayerStatsBatch(uids) {
    const unique = [...new Set((Array.isArray(uids) ? uids : []).map(uid => String(uid || '').trim()).filter(Boolean))];
    const now = Date.now();
    const result = {};

    for (const uid of unique) {
        const cached = playerStatsCache.get(uid);
        if (cached && now - cached.at < PLAYER_STATS_TTL) result[uid] = cached.data;
    }

    let missing = unique.filter(uid => !result[uid]);
    if (!missing.length) return result;

    // Если этот uid уже запрашивается другим посетителем — ждём общий запрос.
    const inflight = missing.map(uid => playerStatsInflight.get(uid)).filter(Boolean);
    if (inflight.length) {
        await Promise.allSettled(inflight);
        missing = missing.filter(uid => {
            const cached = playerStatsCache.get(uid);
            if (cached) result[uid] = cached.data;
            return !cached;
        });
    }
    if (!missing.length) return result;

    const chunks = [];
    for (let i = 0; i < missing.length; i += 5) chunks.push(missing.slice(i, i + 5));

    const tasks = chunks.map(chunk => async () => {
        const promise = fetchProfileChunk(chunk);
        for (const uid of chunk) playerStatsInflight.set(uid, promise);
        try {
            const profiles = await promise;
            for (const profile of profiles) {
                const stats = extractProfileStats(profile);
                if (!stats.uid) continue;
                playerStatsCache.set(stats.uid, { at: Date.now(), data: stats });
                if (chunk.includes(stats.uid)) result[stats.uid] = stats;
            }
        } finally {
            for (const uid of chunk) playerStatsInflight.delete(uid);
        }
    });

    await runWithConcurrency(tasks, 4);

    // Часть профилей могла не прийти — отдаём нули, чтобы таблица не ломалась.
    for (const uid of missing) {
        if (!result[uid]) {
            const empty = {
                uid,
                nick: '',
                clanTag: null,
                clanName: null,
                registeredAt: null,
                lastBattleAt: null,
                battles: 0,
                wins: 0,
                kills: 0,
                deaths: 0,
                airKills: 0,
                groundKills: 0,
                navalKills: 0,
                winRate: null,
                kd: null,
                unavailable: true,
            };
            playerStatsCache.set(uid, { at: Date.now(), data: empty });
            result[uid] = empty;
        }
    }

    return result;
}

// Статистика состава полка: карточка + профили всех участников.
async function getSquadronStats(identifier, { force = false } = {}) {
    const details = await getSquadronDetails(identifier, { force });
    if (!details) return null;

    const cacheKey = details.id || details.name.toLowerCase();
    const cached = squadronStatsCache.get(cacheKey);
    if (!force && cached && Date.now() - cached.at < SQUAD_STATS_TTL) {
        return {
            squadron: details,
            players: cached.data.players.map(player => ({ ...player })),
            totals: { ...cached.data.totals },
            updatedAt: cached.at,
            cached: true,
        };
    }

    const statsByUid = await getPlayerStatsBatch(details.members.map(member => member.uid));
    const players = details.members.map(member => {
        const stats = statsByUid[member.uid] || {};
        return {
            ...member,
            battles: wtNumber(stats.battles),
            wins: wtNumber(stats.wins),
            kills: wtNumber(stats.kills),
            deaths: wtNumber(stats.deaths),
            airKills: wtNumber(stats.airKills),
            groundKills: wtNumber(stats.groundKills),
            navalKills: wtNumber(stats.navalKills),
            winRate: stats.winRate === null || stats.winRate === undefined ? null : wtNumber(stats.winRate),
            kd: stats.kd === null || stats.kd === undefined ? null : wtNumber(stats.kd),
            lastBattleAt: stats.lastBattleAt || null,
            statsAvailable: !stats.unavailable,
        };
    });

    const totals = players.reduce((acc, player) => {
        acc.battles += player.battles;
        acc.wins += player.wins;
        acc.kills += player.kills;
        acc.deaths += player.deaths;
        acc.airKills += player.airKills;
        acc.groundKills += player.groundKills;
        acc.navalKills += player.navalKills;
        return acc;
    }, { battles: 0, wins: 0, kills: 0, deaths: 0, airKills: 0, groundKills: 0, navalKills: 0 });
    totals.winRate = totals.battles > 0 ? totals.wins / totals.battles : null;
    totals.kd = totals.deaths > 0 ? totals.kills / totals.deaths : null;

    const updatedAt = Date.now();
    squadronStatsCache.set(cacheKey, { at: updatedAt, data: { players, totals } });
    return {
        squadron: details,
        players: players.map(player => ({ ...player })),
        totals,
        updatedAt,
        cached: false,
        partial: players.some(player => !player.statsAvailable),
    };
}

// ============================================================
// ---- Техника игрока за текущий сезон полковых боёв ----
// WTApi хранит реплеи полковых боёв (LightReplay): в каждом есть состав
// команды, техника (unitId), килы, смерти и счёт. Собираем все бои
// текущего сезона и группируем статистику по технике конкретного игрока.
// ============================================================

// Запасной вариант, если WTApi не отдал сезон в карточке полка:
// сезоны ПБ идут двухмесячными периодами, стартуя с чётных месяцев UTC
// (январь, март, май, июль, сентябрь, ноябрь).
function fallbackSquadronSeason(nowSec) {
    const now = new Date(nowSec * 1000);
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth();
    const startMonth = month - (month % 2);
    const startTs = Math.floor(Date.UTC(year, startMonth, 1) / 1000);
    const endTs = Math.floor(Date.UTC(year, startMonth + 2, 1) / 1000) - 1;
    return { id: null, numInYear: null, startTs, endTs };
}

function resolveSquadronSeason(squadron, nowSec) {
    const raw = squadron?.season;
    const startTs = Number(raw?.startTs);
    const endTs = Number(raw?.endTs);
    if (Number.isFinite(startTs) && startTs > 0) {
        return {
            id: Number.isFinite(Number(raw?.id)) && Number(raw.id) > 0 ? Number(raw.id) : null,
            numInYear: Number.isFinite(Number(raw?.numInYear)) && Number(raw.numInYear) > 0 ? Number(raw.numInYear) : null,
            startTs,
            endTs: Number.isFinite(endTs) && endTs > startTs ? endTs : null,
        };
    }
    return fallbackSquadronSeason(nowSec);
}

function tagMatcher(tag) {
    const key = stripTagDecor(tag || '').toLowerCase();
    return (value) => {
        const other = stripTagDecor(value || '').toLowerCase();
        return Boolean(key) && Boolean(other) && key === other;
    };
}

// Реплеи полка за текущий сезон. Если передан playerId, WTApi отдаёт только
// бои этого игрока — это в разы быстрее, чем тянуть весь полк.
async function getSquadronSeasonGames(squadron, { force = false, playerId = null } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const season = resolveSquadronSeason(squadron, now);
    const to = Math.min(season.endTs || now, now);
    const tag = squadron.tag || squadron.name;
    const playerFilter = String(playerId || '').trim();
    const cacheKey = stripTagDecor(tag).toLowerCase() + ':' + season.startTs + ':' + season.endTs + ':' + (playerFilter || 'all');
    const cached = squadronSeasonGamesCache.get(cacheKey);
    if (!force && cached && Date.now() - cached.at < SQUAD_SEASON_GAMES_TTL) {
        return cached;
    }

    let games = [];
    let source = 'wtapi';
    try {
        games = await fetchSqbReplaysRange(
            tag,
            season.startTs,
            to,
            playerFilter ? 10 : SQUAD_SEASON_GAMES_MAX_PAGES,
            playerFilter || null
        );
    } catch (error) {
        console.error('Squadron season replays error:', error.message);
    }

    if (!games.length) {
        source = 'cache';
        try {
            const local = await readReplaysFromCache(tag, 10000, true);
            games = local.games.filter(game => {
                const ts = Number(game.starttime_unix || game.endtime_unix || 0);
                if (ts < season.startTs || ts > to) return false;
                if (!playerFilter) return true;
                const match = game.match || {};
                const teams = [match.winning_team?.players, match.losing_team?.players];
                return teams.some(team => Array.isArray(team)
                    && team.some(player => String(player?.uid || '') === playerFilter));
            });
        } catch (error) {
            console.error('Squadron season local cache error:', error.message);
        }
    }

    const payload = {
        at: Date.now(),
        tag,
        season,
        fromTs: season.startTs,
        toTs: to,
        games,
        source,
    };

    // Держим в памяти не больше 40 записей (полк + отдельные игроки).
    if (squadronSeasonGamesCache.size >= 40) {
        const oldestKey = squadronSeasonGamesCache.keys().next().value;
        if (oldestKey) squadronSeasonGamesCache.delete(oldestKey);
    }
    squadronSeasonGamesCache.set(cacheKey, payload);
    return payload;
}

// Группировка боёв сезона по технике одного игрока.
function aggregatePlayerSeasonVehicles(squadron, seasonGames, member) {
    const uid = String(member?.uid || '').trim();
    const isOurTag = tagMatcher(squadron.tag || squadron.name);
    const vehicles = new Map();
    const totals = {
        battles: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        kills: 0,
        airKills: 0,
        groundKills: 0,
        deaths: 0,
        score: 0,
        winRate: null,
        kd: null,
        firstElo: null,
        lastElo: null,
        change: null,
        vehiclesCount: 0,
        lastBattleAt: null,
    };

    const ordered = [...seasonGames].sort(
        (a, b) => (a.starttime_unix || a.endtime_unix || 0) - (b.starttime_unix || b.endtime_unix || 0)
    );

    for (const game of ordered) {
        const match = game.match || {};
        const ourWin = isOurTag(match.winning_squadron);
        const ourLoss = isOurTag(match.losing_squadron);
        if (!ourWin && !ourLoss) continue;

        const team = ourWin ? match.winning_team?.players : match.losing_team?.players;
        if (!Array.isArray(team)) continue;

        const player = team.find(entry => String(entry?.uid || '') === uid);
        if (!player) continue;

        const airKills = Math.max(0, Math.floor(Number(player.air_kills ?? player.airKills) || 0));
        const groundKills = Math.max(0, Math.floor(Number(player.ground_kills ?? player.groundKills) || 0));
        const kills = Math.max(airKills + groundKills, Math.floor(Number(player.kills) || 0));
        const deaths = Math.max(0, Math.floor(Number(player.deaths) || 0));
        const score = Math.max(0, Math.floor(Number(player.score) || 0));
        const battleTs = Number(game.starttime_unix || game.endtime_unix || 0) || null;

        totals.battles += 1;
        totals.kills += kills;
        totals.airKills += airKills;
        totals.groundKills += groundKills;
        totals.deaths += deaths;
        totals.score += score;
        if (!totals.lastBattleAt || (battleTs && battleTs > totals.lastBattleAt)) {
            totals.lastBattleAt = battleTs;
        }

        if (match.draw) totals.draws += 1;
        else if (ourWin) totals.wins += 1;
        else totals.losses += 1;

        const eloStart = Number(player.elo?.start);
        const eloEnd = Number(player.elo?.end);
        if (Number.isFinite(eloStart) && Number.isFinite(eloEnd) && eloStart > 0 && eloEnd > 0) {
            if (totals.firstElo === null) totals.firstElo = eloStart;
            totals.lastElo = eloEnd;
        }

        const unitId = String(player.unitId || '');
        const name = String(player.vehicle || player.name || unitId || '—');
        const key = unitId || name;
        let row = vehicles.get(key);
        if (!row) {
            row = {
                unitId,
                name,
                unitType: String(player.unitType || ''),
                unitClass: String(player.unitClass || ''),
                battles: 0,
                wins: 0,
                losses: 0,
                draws: 0,
                kills: 0,
                airKills: 0,
                groundKills: 0,
                deaths: 0,
                score: 0,
                winRate: null,
                kd: null,
                lastAt: null,
            };
            vehicles.set(key, row);
        }
        row.battles += 1;
        row.kills += kills;
        row.airKills += airKills;
        row.groundKills += groundKills;
        row.deaths += deaths;
        row.score += score;
        if (match.draw) row.draws += 1;
        else if (ourWin) row.wins += 1;
        else row.losses += 1;
        if (!row.lastAt || (battleTs && battleTs > row.lastAt)) row.lastAt = battleTs;
    }

    const vehicleList = [...vehicles.values()]
        .map(row => {
            const decided = row.wins + row.losses;
            return {
                ...row,
                winRate: decided > 0 ? row.wins / decided : null,
                kd: row.deaths > 0 ? row.kills / row.deaths : (row.kills > 0 ? row.kills : null),
            };
        })
        .sort((a, b) => b.battles - a.battles || b.kills - a.kills || a.name.localeCompare(b.name));

    const decided = totals.wins + totals.losses;
    totals.winRate = decided > 0 ? totals.wins / decided : null;
    totals.kd = totals.deaths > 0 ? totals.kills / totals.deaths : (totals.kills > 0 ? totals.kills : null);
    totals.change = totals.firstElo === null || totals.lastElo === null
        ? null
        : Math.round(totals.lastElo - totals.firstElo);
    totals.vehiclesCount = vehicleList.length;

    return { totals, vehicles: vehicleList };
}

// Публичная функция: статистика техники участника полка за текущий сезон.
async function getSquadronPlayerVehicles(identifier, uid, { force = false } = {}) {
    const targetUid = String(uid || '').trim();
    if (!targetUid) return null;

    const squadron = await getSquadronDetails(identifier, { force });
    if (!squadron) return null;

    const member = (squadron.members || []).find(item => String(item.uid) === targetUid);
    if (!member) return null;

    const seasonData = await getSquadronSeasonGames(squadron, { force, playerId: targetUid });
    const aggregated = aggregatePlayerSeasonVehicles(squadron, seasonData.games, member);
    const season = seasonData.season;

    return {
        player: {
            uid: member.uid,
            nick: member.nick,
            role: member.role,
            roleCode: member.roleCode,
            points: member.points,
            joinedAt: member.joinedAt,
            maxRank: member.maxRank,
        },
        squadron: {
            id: squadron.id,
            name: squadron.name,
            tag: squadron.tag,
            rank: squadron.rank,
        },
        season: {
            id: season.id,
            numInYear: season.numInYear,
            startTs: season.startTs,
            endTs: season.endTs,
        },
        totals: aggregated.totals,
        vehicles: aggregated.vehicles,
        updatedAt: Date.now(),
        source: seasonData.source,
    };
}

// Ищет полк по названию/тегу так же, как /полк список: сначала полное имя
// из лидерборда (ASCII — безопасно для заголовков), затем тег.
async function resolveRegimentForStats(regiment) {
    const info = await getRegimentFullNameWTApi(regiment);
    const candidates = [];
    if (info?.name) candidates.push(info.name);
    if (info?.tag) {
        const asciiTag = info.tag.replace(/[^\x20-\x7E]/g, '');
        if (asciiTag) candidates.push(asciiTag);
    }
    candidates.push(regiment);

    for (const candidate of candidates) {
        const source = await getRegimentPlayersWTApi(candidate);
        if (source && source.members && source.members.length > 0) return source;
    }
    return null;
}

function startOfUtcDayTs() {
    // Игровой день War Thunder сбрасывается в 00:00 UTC
    const now = new Date();
    return Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);
}

// Полковые бои идут двумя сессиями по МСК (UTC+3, без перехода на летнее время):
//   04:00–10:00 и 17:00–01:00 следующего дня.
// Для карточки берём текущую сессию, а если сейчас перерыв — последнюю завершённую.
const SQB_MSK_OFFSET = 3 * 3600;

function getSqbSessionRange(nowSec = Math.floor(Date.now() / 1000)) {
    const msk = new Date((nowSec + SQB_MSK_OFFSET) * 1000);
    const year = msk.getUTCFullYear();
    const month = msk.getUTCMonth();
    const day = msk.getUTCDate();
    // МСК-время → unix (обратно вычитаем смещение)
    const at = (dayOffset, hours) =>
        Math.floor(Date.UTC(year, month, day + dayOffset, hours, 0, 0) / 1000) - SQB_MSK_OFFSET;

    const hour = msk.getUTCHours() + msk.getUTCMinutes() / 60 + msk.getUTCSeconds() / 3600;

    // Вечерняя сессия: 17:00 → 01:00 следующего дня
    if (hour >= 17 || hour < 1) {
        return {
            fromTs: hour >= 17 ? at(0, 17) : at(-1, 17),
            toTs: nowSec,
            label: '17:00–01:00 МСК',
            active: true,
        };
    }
    // Утренняя сессия: 04:00 → 10:00
    if (hour >= 4 && hour < 10) {
        return { fromTs: at(0, 4), toTs: nowSec, label: '04:00–10:00 МСК', active: true };
    }
    // Перерыв: показываем последнюю завершённую сессию
    if (hour < 4) {
        return { fromTs: at(-1, 17), toTs: at(0, 1), label: '17:00–01:00 МСК', active: false };
    }
    return { fromTs: at(0, 4), toTs: at(0, 10), label: '04:00–10:00 МСК', active: false };
}

// ---- Статистика полка за период (по умолчанию — сегодня) ----
// Возвращает:
//   battles   — сколько уникальных полковых боёв сыграно за период
//   clanDelta — сумма изменений рейтинга полка (clanElo.start → clanElo.end)
//   rating    — текущий рейтинг полка из лидерборда (astat.dr_era5_hist)
//   place     — место в лидерборде
//   players   — [{ nick, points, change, battles }] только те, кто играл
async function getRegimentDayStatsWTApi(regiment, { fromTs, toTs } = {}) {
    if (!WTAPI_KEY) return null;
    const now = Math.floor(Date.now() / 1000);
    const from = Number.isFinite(Number(fromTs)) ? Math.floor(Number(fromTs)) : startOfUtcDayTs();
    const to = Number.isFinite(Number(toTs)) ? Math.floor(Number(toTs)) : now;

    const source = await resolveRegimentForStats(regiment);
    if (!source) return null;

    const tag = source.tag || regiment;
    const clanKey = stripTagDecor(tag).toLowerCase();
    const isOurTag = (value) => {
        const key = stripTagDecor(value).toLowerCase();
        return Boolean(key) && key === clanKey;
    };

    const sessionRange = getSqbSessionRange(to);
    const games = await fetchSqbReplaysRange(tag, Math.min(from, sessionRange.fromTs), to);
    const memberPoints = new Map(
        (source.members || []).map((m) => [m.name, Math.floor(Number(m.points) || 0)])
    );

    let battles = 0;
    let clanDelta = 0;
    const perPlayer = new Map();

    // От старых к новым: первое elo.start и последнее elo.end за период
    const ordered = [...games].sort(
        (a, b) => (a.starttime_unix || a.endtime_unix || 0) - (b.starttime_unix || b.endtime_unix || 0)
    );

    for (const game of ordered) {
        if (Number(game.endtime_unix || 0) < from) continue;
        const match = game.match || {};
        const team = isOurTag(match.winning_squadron)
            ? match.winning_team?.players
            : isOurTag(match.losing_squadron)
                ? match.losing_team?.players
                : null;
        if (!team) continue;
        battles += 1;

        for (const entry of game.clanElo || []) {
            if (!isOurTag(entry.tag)) continue;
            const delta = Number(entry.end) - Number(entry.start);
            if (Number.isFinite(delta)) clanDelta += delta;
        }

        for (const player of team) {
            if (!player || !player.nick || !player.elo) continue;
            const start = Number(player.elo.start);
            const end = Number(player.elo.end);
            if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
            const current = perPlayer.get(player.nick);
            if (current) {
                current.last = end;
                current.battles += 1;
            } else {
                perPlayer.set(player.nick, { first: start, last: end, battles: 1 });
            }
        }
    }

    const players = [...perPlayer.entries()]
        .map(([nick, value]) => ({
            nick,
            points: memberPoints.has(nick) ? memberPoints.get(nick) : Math.round(value.last),
            change: Math.round(value.last - value.first),
            battles: value.battles,
        }))
        .sort((a, b) => b.points - a.points || b.change - a.change || a.nick.localeCompare(b.nick));

    // ---- винрейт текущей (или последней) сессии полковых боёв ----
    let sessionWins = 0;
    let sessionLosses = 0;
    let sessionDraws = 0;
    for (const game of games) {
        const end = Number(game.endtime_unix || 0);
        if (end < sessionRange.fromTs || end > sessionRange.toTs) continue;
        const match = game.match || {};
        const ourWin = isOurTag(match.winning_squadron);
        const ourLoss = isOurTag(match.losing_squadron);
        if (!ourWin && !ourLoss) continue;
        if (match.draw) {
            sessionDraws += 1;
        } else if (ourWin) {
            sessionWins += 1;
        } else {
            sessionLosses += 1;
        }
    }
    const sessionDecided = sessionWins + sessionLosses;
    const session = {
        ...sessionRange,
        battles: sessionWins + sessionLosses + sessionDraws,
        wins: sessionWins,
        losses: sessionLosses,
        draws: sessionDraws,
        winrate: sessionDecided > 0 ? Math.round((sessionWins / sessionDecided) * 100) : null,
    };

    return {
        name: source.name,
        tag,
        place: source.place,
        rating: Math.round(Number(source.totalPoints) || 0),
        membersCount: source.membersCount || (source.members || []).length,
        fromTs: from,
        toTs: to,
        battles,
        clanDelta,
        players,
        session,
    };
}

// ---- Статистика игроков полка за текущую (или последнюю) сессию ПБ ----
// Считается по реплеям: килы = airKills + groundKills, смерти = deaths,
// бои = количество боёв, в которых игрок участвовал.
// Если переданы явные fromTs/toTs (например, только что завершившаяся сессия
// для автоотчёта), диапазон не обрезается текущей сессией, а label берётся
// по времени окончания, active всегда false.
// Возвращает:
//   players — [{ nick, kills, deaths, battles, kd, kb, change }]
//   session — { label, active, battles, fromTs, toTs }
//   totals  — суммарные килы/смерти/бои + суммарное изменение рейтинга
async function getRegimentSessionStatsWTApi(regiment, { fromTs, toTs } = {}) {
    if (!WTAPI_KEY) return null;
    const now = Math.floor(Date.now() / 1000);
    const explicitFrom = Number(fromTs);
    const explicitTo = Number(toTs);
    const hasFrom = Number.isFinite(explicitFrom) && explicitFrom > 0;
    const hasTo = Number.isFinite(explicitTo) && explicitTo > 0;

    let sessionRange;
    if (hasFrom || hasTo) {
        const from = hasFrom ? Math.floor(explicitFrom) : getSqbSessionRange(now).fromTs;
        const to = hasTo ? Math.floor(explicitTo) : now;
        sessionRange = {
            fromTs: from,
            toTs: to,
            label: getSqbSessionRange(to).label,
            active: false,
        };
    } else {
        sessionRange = getSqbSessionRange(now);
    }

    const from = sessionRange.fromTs;
    const to = sessionRange.toTs;

    const source = await resolveRegimentForStats(regiment);
    if (!source) return null;

    const tag = source.tag || regiment;
    const clanKey = stripTagDecor(tag).toLowerCase();
    const isOurTag = (value) => {
        const key = stripTagDecor(value).toLowerCase();
        return Boolean(key) && key === clanKey;
    };

    const games = await fetchSqbReplaysRange(tag, from, to);
    const perPlayer = new Map();
    let battles = 0;
    let totalKills = 0;
    let totalDeaths = 0;

    // От старых к новым: первое elo.start и последнее elo.end за период
    const ordered = [...games].sort(
        (a, b) => (a.starttime_unix || a.endtime_unix || 0) - (b.starttime_unix || b.endtime_unix || 0)
    );

    for (const game of ordered) {
        const end = Number(game.endtime_unix || 0);
        if (end < from || end > to) continue;
        const match = game.match || {};
        const team = isOurTag(match.winning_squadron)
            ? match.winning_team?.players
            : isOurTag(match.losing_squadron)
                ? match.losing_team?.players
                : null;
        if (!team) continue;
        battles += 1;

        for (const player of team) {
            if (!player || !player.nick) continue;
            const kills = Math.max(0, Math.floor(Number(player.kills) || 0));
            const deaths = Math.max(0, Math.floor(Number(player.deaths) || 0));
            totalKills += kills;
            totalDeaths += deaths;

            const eloStart = Number(player.elo?.start);
            const eloEnd = Number(player.elo?.end);
            const hasElo = Number.isFinite(eloStart) && Number.isFinite(eloEnd);

            const current = perPlayer.get(player.nick);
            if (current) {
                current.kills += kills;
                current.deaths += deaths;
                current.battles += 1;
                if (hasElo) {
                    if (current.first === null) current.first = eloStart;
                    current.last = eloEnd;
                }
            } else {
                perPlayer.set(player.nick, {
                    kills,
                    deaths,
                    battles: 1,
                    first: hasElo ? eloStart : null,
                    last: hasElo ? eloEnd : null,
                });
            }
        }
    }

    const players = [...perPlayer.entries()]
        .map(([nick, value]) => ({
            nick,
            kills: value.kills,
            deaths: value.deaths,
            battles: value.battles,
            kd: value.deaths > 0 ? value.kills / value.deaths : value.kills,
            kb: value.battles > 0 ? value.kills / value.battles : 0,
            change: value.first === null || value.last === null
                ? null
                : Math.round(value.last - value.first),
        }))
        .sort((a, b) => b.kd - a.kd || b.kills - a.kills || a.nick.localeCompare(b.nick));

    const totalChange = players.reduce(
        (sum, player) => sum + (Number.isFinite(player.change) ? player.change : 0),
        0
    );

    return {
        name: source.name,
        tag,
        session: { ...sessionRange, battles, fromTs: from, toTs: to },
        totals: { kills: totalKills, deaths: totalDeaths, battles, change: totalChange },
        players,
    };
}

// ---- Разрешение имени/тега полка через сайт warthunder.com (без wtapi.dev) ----
async function getRegimentFullNameWTApi(tag) {
    const q = String(tag || '').trim();
    if (!q) return null;
    try {
        const found = await findClanByTag(q, 80);
        if (found) {
            return {
                name: found.name,
                tag: found.tag || found.rawTag || q,
                tagl: siteClanKey(found.tag || q),
            };
        }
    } catch (e) {
        // ignore
    }
    // fallback: попробуем получить claninfo напрямую по введённому имени
    try {
        const info = await fetchClanInfoByName(q);
        if (info) {
            return { name: info.name || q, tag: info.tag || q, tagl: siteClanKey(info.tag || q) };
        }
    } catch { /* ignore */ }
    return null;
}

// ---- Поиск полка через WTApi (лидерборд + clan), без WebSocket ----
// Старый поиск открывал SQB-стрим и пытался JSON.parse-ить бинарный
// zstd+protobuf, из-за чего возвращал мусор. Стрим для поиска не нужен:
// состав и очки полка отдаёт обычный REST /v1/game/clan.
async function searchRegimentWTApi(regimentName) {
    const info = await getRegimentFullNameWTApi(regimentName);
    const queries = [info?.name, info?.tag, regimentName].filter(Boolean);
    const seen = new Set();

    for (const q of queries) {
        if (seen.has(q)) continue;
        seen.add(q);
        try {
            const clan = await getSquadronWTApi(q);
            if (clan && clan.members && clan.members.length > 0) {
                return {
                    name: clan.name,
                    tag: clan.tag || (info ? info.tag : null),
                    members: clan.members.map(m => ({ nick: m.name, points: m.points })),
                    members_cnt: clan.members.length,
                    totalPoints: clan.totalPoints,
                };
            }
        } catch (e) {
            const status = e.response?.status || e.code;
            if (status !== 404) {
                console.error('WTApi clan search error:', status, e.message);
            }
        }
    }
    return null;
}
