// Данные для публичной страницы «Составы ПБ».
//
// Список полков берём с открытой таблицы War Thunder (топ-800, 20 полков
// на страницу), а составы — из уже разобранных полковых боёв. WTApi для
// этой страницы не нужен: если ключ недоступен, страница продолжает работать.

import axios from 'axios';
import fs from 'node:fs/promises';
import path from 'node:path';
import { REPLAYS_DIR, isReplayComplete, getKnownClanTags } from './wt-api.js';
import { fetchClanProfileByName, resolveClanProfileByTag, stripTagDecor } from './wrpl/site.js';
import { loadClanLineups, selectTeam, gameTimestamp } from './assistant-lineups.js';

const LEADERBOARD_URL = page =>
    `https://warthunder.com/en/community/getclansleaderboard/dif/_hist/page/${page}/sort/dr_era5`;
const LEADERBOARD_PAGES = 40;
const LEADERBOARD_TTL_MS = 30 * 60 * 1000;
const LEADERBOARD_FAIL_TTL_MS = 2 * 60 * 1000;
const LEADERBOARD_PAGE_TIMEOUT_MS = 20000;
const LEADERBOARD_CONCURRENCY = 5;
const PROFILE_TIMEOUT_MS = 9000;
const LINEUP_INDEX_TTL_MS = 2 * 60 * 1000;
const MSK_OFFSET_SECONDS = 3 * 60 * 60;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CACHE_FILE = path.join(path.dirname(REPLAYS_DIR), 'lineups-leaderboard.json');

let leaderboardCache = { at: 0, rows: [], partial: false };
let leaderboardInflight = null;
let leaderboardFailedAt = 0;
let diskLoaded = false;

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function withTimeout(promise, ms) {
    let timer;
    return Promise.race([
        promise,
        new Promise(resolve => {
            timer = setTimeout(() => resolve(null), ms);
        }),
    ]).finally(() => clearTimeout(timer));
}

function decodeHtml(value) {
    return String(value || '')
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
        .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
        .replace(/&nbsp;/gi, ' ')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&amp;/gi, '&');
}

function stripHtml(value) {
    return decodeHtml(
        String(value || '')
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/\s+/g, ' ')
        .trim();
}

function mapLeaderboardRow(clan, fallbackRank) {
    const rawTag = String(clan?.tag || '');
    const tagKey = stripTagDecor(rawTag).toLowerCase();
    const name = stripHtml(clan?.name || '');
    const pos = Number(clan?.pos);
    return {
        id: String(clan?._id || ''),
        rank: Number.isFinite(pos) ? pos + 1 : fallbackRank,
        name,
        tag: rawTag,
        tagKey,
        region: stripHtml(clan?.region || clan?.regionl || ''),
        members: Number(clan?.members_cnt) || 0,
        points: Number(clan?.astat?.dr_era5_hist) || 0,
    };
}

async function fetchLeaderboardPage(page) {
    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const { data } = await axios.get(LEADERBOARD_URL(page), {
                timeout: LEADERBOARD_PAGE_TIMEOUT_MS,
                headers: {
                    'User-Agent': UA,
                    'Accept': 'application/json, text/plain, */*',
                    'Accept-Language': 'en-US,en;q=0.9,ru;q=0.8',
                },
                validateStatus: status => status === 200,
            });
            return Array.isArray(data?.data) ? data.data : [];
        } catch (error) {
            lastError = error;
            if (attempt === 0) await delay(250);
        }
    }
    throw lastError || new Error('leaderboard page unavailable');
}

async function mapWithConcurrency(items, limit, task) {
    const results = new Array(items.length);
    let cursor = 0;
    const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (cursor < items.length) {
            const index = cursor++;
            results[index] = await task(items[index], index);
        }
    });
    await Promise.all(workers);
    return results;
}

async function loadDiskCache() {
    if (diskLoaded) return;
    diskLoaded = true;
    try {
        const raw = await fs.readFile(CACHE_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed?.rows) && parsed.rows.length) {
            leaderboardCache = {
                at: Number(parsed.at) || 0,
                rows: parsed.rows,
                partial: Boolean(parsed.partial),
            };
        }
    } catch {
        // Первый запуск без файла — просто загрузим с сайта.
    }
}

async function saveDiskCache() {
    try {
        await fs.mkdir(path.dirname(CACHE_FILE), { recursive: true });
        await fs.writeFile(CACHE_FILE, JSON.stringify({
            at: leaderboardCache.at,
            rows: leaderboardCache.rows,
            partial: leaderboardCache.partial,
        }), 'utf8');
    } catch {
        // Кэш на диске не критичен: в памяти данные уже есть.
    }
}

async function fetchLeaderboard() {
    const pages = Array.from({ length: LEADERBOARD_PAGES }, (_, index) => index + 1);
    const results = await mapWithConcurrency(pages, LEADERBOARD_CONCURRENCY, async page => {
        try {
            return { page, rows: await fetchLeaderboardPage(page) };
        } catch (error) {
            console.error('Lineups leaderboard page error:', page, error?.message || error);
            return { page, rows: [], failed: true };
        }
    });

    const byId = new Map();
    let failed = 0;
    for (const result of results) {
        if (!result.rows.length) {
            failed += 1;
            continue;
        }
        result.rows.forEach((clan, index) => {
            const row = mapLeaderboardRow(clan, (result.page - 1) * 20 + index + 1);
            if (!row.id && !row.tagKey) return;
            const key = row.id || row.tagKey;
            if (!byId.has(key)) byId.set(key, row);
        });
    }

    const rows = [...byId.values()]
        .sort((a, b) => (a.rank || 9999) - (b.rank || 9999))
        .slice(0, 800);
    if (!rows.length) throw new Error('leaderboard is empty');

    leaderboardCache = {
        at: Date.now(),
        rows,
        partial: failed > 0,
    };
    await saveDiskCache();
    return leaderboardCache;
}

export async function loadPublicClanLeaderboard(force = false) {
    await loadDiskCache();
    const now = Date.now();
    const age = now - leaderboardCache.at;

    if (!force && leaderboardCache.rows.length) {
        if (age < LEADERBOARD_TTL_MS) {
            return { ...leaderboardCache, cached: true };
        }
        if (now - leaderboardFailedAt < LEADERBOARD_FAIL_TTL_MS) {
            return { ...leaderboardCache, cached: true, stale: true };
        }
    }
    if (!force && !leaderboardCache.rows.length && now - leaderboardFailedAt < LEADERBOARD_FAIL_TTL_MS) {
        throw new Error('leaderboard is temporarily unavailable');
    }

    if (leaderboardInflight) return leaderboardInflight;

    leaderboardInflight = fetchLeaderboard()
        .then(data => ({ ...data, cached: false }))
        .catch(error => {
            leaderboardFailedAt = Date.now();
            if (leaderboardCache.rows.length) {
                console.error('Lineups leaderboard refresh failed, using cache:', error.message);
                return { ...leaderboardCache, cached: true, stale: true, error: error.message };
            }
            throw error;
        })
        .finally(() => {
            leaderboardInflight = null;
        });

    return leaderboardInflight;
}

let lineupIndexCache = { at: 0, byTag: new Map() };
let lineupIndexInflight = null;

function normalizeClanKey(value) {
    return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function rosterSignature(players) {
    return (Array.isArray(players) ? players : [])
        .map(player => normalizeClanKey(player?.nick || player?.name || ''))
        .filter(Boolean)
        .sort()
        .join('|');
}

// Сессии полковых боёв идут по МСК: утро 04:00–10:00, вечер 17:00–01:00.
function mskSessionOf(timestamp) {
    const seconds = Number(timestamp);
    if (!Number.isFinite(seconds) || seconds <= 0) return '';
    const date = new Date((seconds + MSK_OFFSET_SECONDS) * 1000);
    const hour = date.getUTCHours() + date.getUTCMinutes() / 60;
    if (hour >= 4 && hour < 10) return 'morning';
    if (hour >= 17 || hour < 1) return 'evening';
    return 'other';
}

// Собирает по кэшу реплеев последний бой каждого полка и его сессию.
// Индекс живёт в памяти, поэтому таблица топ-800 не читает файлы на каждый запрос.
async function buildLineupIndex() {
    const byTag = new Map();
    let names;
    try {
        names = await fs.readdir(REPLAYS_DIR);
    } catch {
        return byTag;
    }

    for (const name of names) {
        if (!name.endsWith('.json')) continue;
        let payload;
        try {
            payload = JSON.parse(await fs.readFile(path.join(REPLAYS_DIR, name), 'utf8'));
        } catch {
            continue;
        }
        const game = payload?.game;
        if (!game || !isReplayComplete(game)) continue;
        const timestamp = gameTimestamp(game);
        if (!timestamp) continue;
        const session = mskSessionOf(timestamp);
        const keys = [...new Set(
            (Array.isArray(payload.tagKeys) && payload.tagKeys.length
                ? payload.tagKeys
                : [payload.tagKey || stripTagDecor(payload.clanTag || '').toLowerCase()])
                .map(value => String(value || '').toLowerCase())
                .filter(Boolean)
        )];
        if (!keys.length) continue;

        const gameId = String(game?.sessionId || timestamp);

        for (const key of keys) {
            let entry = byTag.get(key);
            if (!entry) {
                entry = {
                    lastAt: 0,
                    lastSession: '',
                    lastMorningAt: 0,
                    lastEveningAt: 0,
                    rosters: new Set(),
                    games: new Set(),
                };
                byTag.set(key, entry);
            }
            if (timestamp > entry.lastAt) {
                entry.lastAt = timestamp;
                entry.lastSession = session;
            }
            if (session === 'morning' && timestamp > entry.lastMorningAt) {
                entry.lastMorningAt = timestamp;
            }
            if (session === 'evening' && timestamp > entry.lastEveningAt) {
                entry.lastEveningAt = timestamp;
            }
            // В одном реплее могут быть теги обоих полков, поэтому состав
            // выбираем отдельно для каждого тега, а не по общему набору.
            const selection = selectTeam(game, new Set([normalizeClanKey(key)]));
            const signature = rosterSignature(selection?.players);
            if (signature) entry.rosters.add(signature);
            entry.games.add(gameId);
        }
    }
    return byTag;
}

async function getLineupIndex() {
    const now = Date.now();
    if (lineupIndexCache.at && now - lineupIndexCache.at < LINEUP_INDEX_TTL_MS) {
        return lineupIndexCache.byTag;
    }
    if (lineupIndexInflight) return lineupIndexInflight;

    lineupIndexInflight = buildLineupIndex()
        .then(byTag => {
            lineupIndexCache = { at: Date.now(), byTag };
            return byTag;
        })
        .catch(error => {
            console.warn('Lineups replay index error:', error.message);
            return lineupIndexCache.byTag;
        })
        .finally(() => {
            lineupIndexInflight = null;
        });

    return lineupIndexInflight;
}

export async function annotateLineupAvailability(rows) {
    const index = await getLineupIndex();
    const tags = new Set(
        getKnownClanTags()
            .map(tag => stripTagDecor(tag).toLowerCase())
            .filter(Boolean)
    );
    return (Array.isArray(rows) ? rows : []).map(row => {
        const entry = index.get(row.tagKey);
        return {
            ...row,
            hasLineups: Boolean(entry) || tags.has(row.tagKey),
            lineupCount: entry ? (entry.rosters.size || entry.games.size) : 0,
            lastLineupAt: entry?.lastAt || 0,
            lastLineupSession: entry?.lastSession || '',
            lastMorningAt: entry?.lastMorningAt || 0,
            lastEveningAt: entry?.lastEveningAt || 0,
        };
    });
}

async function loadClanProfile(tag, name) {
    const requests = [];
    if (name) {
        requests.push(
            withTimeout(
                Promise.resolve(fetchClanProfileByName(name)).catch(() => null),
                PROFILE_TIMEOUT_MS
            )
        );
    } else {
        requests.push(Promise.resolve(null));
    }
    if (tag) {
        requests.push(
            withTimeout(
                Promise.resolve(resolveClanProfileByTag(tag)).catch(() => null),
                PROFILE_TIMEOUT_MS
            )
        );
    } else {
        requests.push(Promise.resolve(null));
    }

    const [byName, byTag] = await Promise.all(requests);
    return byName || byTag || null;
}

export async function getClanLineupPageData({ tag, name, limit = 10 } = {}) {
    const cleanTag = String(tag || '').trim();
    const cleanName = String(name || '').trim();
    const query = cleanTag || cleanName;
    if (!query) return null;

    const profile = await loadClanProfile(cleanTag, cleanName);
    const data = await loadClanLineups(query, {
        limit: Math.max(1, Math.min(20, Number(limit) || 10)),
        profile,
        altQuery: cleanTag && cleanName ? cleanName : '',
    });

    return {
        clan: {
            name: profile?.name || cleanName || cleanTag,
            tag: profile?.tag || cleanTag,
            rating: Number.isFinite(Number(profile?.squadronRating))
                ? Number(profile.squadronRating)
                : null,
            membersCount: Array.isArray(profile?.members) ? profile.members.length : null,
            fetchedAt: profile?.fetchedAt || null,
        },
        session: data.session,
        games: data.games,
        rawGames: data.rawGames,
    };
}
