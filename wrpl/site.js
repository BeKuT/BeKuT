// Получение списка полковых боёв и очков игроков через сайт War Thunder (без wtapi.dev).
// Список боёв: POST https://warthunder.com/ru/api/replay (требует WT_COOKIE в окружении),
// как в seshb0y/Bots. Очки/состав: скрейпинг страницы клана community/claninfo.

import axios from 'axios';
import cheerio from 'cheerio';

const SITE_EN = 'https://warthunder.com/en/community';
const SITE_RU = 'https://warthunder.com/ru';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

const http = axios.create({
    timeout: 30000,
    headers: {
        'User-Agent': UA,
        'Accept-Language': 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7',
    },
    maxRedirects: 5,
});

function warThunderHeaders(language = 'ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7') {
    const headers = { 'User-Agent': UA, 'Accept-Language': language };
    const cookie = process.env.WT_COOKIE || process.env.WT_REPLAY_COOKIE || '';
    if (cookie) headers.Cookie = cookie;
    return headers;
}

export function stripTagDecor(tag) {
    return String(tag || '').replace(/[^\p{L}\p{N}_-]/gu, '').trim();
}

export function clanKey(tag) {
    return stripTagDecor(tag).toLowerCase();
}

/** Список полковых боёв с warthunder.com. Нужна cookie WT_COOKIE. */
export async function listClanBattles(params = {}) {
    const cookie = process.env.WT_COOKIE || process.env.WT_REPLAY_COOKIE || '';
    if (!cookie) throw new Error('NO_WT_COOKIE');
    const { data } = await http.post(
        `${SITE_RU}/api/replay`,
        {
            gameMode: ['realistic'],
            gameType: 'clanBattle',
            techType: 'all',
            findMissionValue: '',
            isUserOwnReplays: false,
            findUserType: 'USERNAME',
            findUserValue: '',
            limit: 10,
            page: 1,
            ...params,
        },
        {
            headers: {
                ...warThunderHeaders(),
                'content-type': 'application/json',
                accept: 'application/json, text/plain, */*',
                referer: 'https://warthunder.com/ru/tournament/replay/',
                Cookie: cookie,
            },
        }
    );
    if (data?.limit === 0 && data?.offset === 0 && !data?.items?.length) {
        throw new Error('WT_COOKIE_EXPIRED');
    }
    return data;
}

function decodeHtml(s) {
    return String(s || '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#\d+;/g, m => {
            const n = parseInt(m.slice(2, -1), 10);
            return Number.isFinite(n) ? String.fromCharCode(n) : m;
        });
}

/**
 * Личные очки (рейтинг ПБ) участников полка со страницы claninfo.
 * Возвращает { name, tag, members: [{name, points}], totalPoints } или null.
 */
export async function fetchClanInfoByName(clanName) {
    const name = String(clanName || '').trim();
    if (!name) return null;
    const candidates = [name, name.replace(/\s+/g, '_'), name.replace(/\s+/g, '%20')];
    const tried = new Set();
    for (const cand of candidates) {
        const slug = encodeURIComponent(cand).replace(/%5F/gi, '_');
        if (tried.has(slug)) continue;
        tried.add(slug);
        try {
            const url = `${SITE_EN}/claninfo/${slug}`;
            const resp = await http.get(url, {
                headers: warThunderHeaders('en-US,en;q=0.9'),
                validateStatus: s => s === 200,
            });
            const html = String(resp.data || '');
            if (!html || html.length < 200) continue;

            // Название/тег из заголовка/страницы (best effort)
            let foundName = name;
            let foundTag = null;
            const titleM = html.match(/<title[^>]*>([^<]+)<\/title>/i);
            if (titleM) {
                const t = decodeHtml(titleM[1]).trim();
                // обычно "Clan NAME - ..." или содержит тег
                const tm = t.match(/Clan\s+(.+?)(?:\s*[-|]|$)/i);
                if (tm) foundName = tm[1].trim() || foundName;
            }
            const tagM = html.match(/squadrons-info__title[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span>/i)
                || html.match(/clan(?:name|tag)[^>]*>[^<]*([^\p{L}\p{N}\s][^<]{0,20}[^\p{L}\p{N}\s])/iu);
            if (tagM) foundTag = decodeHtml(tagM[1]).trim();

            const members = [];
            // Сетка участников: ссылка userinfo + следующая ячейка с рейтингом
            const re = /href="[^"]*\/community\/userinfo\/[^"]*"[^>]*>\s*([^<]+?)\s*<\/a>\s*<\/div>\s*<div[^>]*class="[^"]*squadrons-members__grid-item[^"]*"[^>]*>\s*([0-9][0-9\s,]*)\s*<\/div>/gis;
            let m;
            while ((m = re.exec(html)) !== null) {
                const nick = decodeHtml(m[1]).trim();
                const pts = parseInt(String(m[2]).replace(/[^\d]/g, ''), 10);
                if (!nick) continue;
                members.push({ name: nick, points: Number.isFinite(pts) ? pts : 0 });
            }

            // fallback: другой порядок/разметка
            if (!members.length) {
                const re2 = /userinfo\/[^"]*"[^>]*>\s*([^<]+?)\s*<\/a>[\s\S]{0,200}?<div[^>]*>\s*([0-9]{1,7})\s*<\/div>/gis;
                while ((m = re2.exec(html)) !== null) {
                    const nick = decodeHtml(m[1]).trim();
                    const pts = parseInt(m[2], 10);
                    if (!nick || nick.length > 40) continue;
                    members.push({ name: nick, points: Number.isFinite(pts) ? pts : 0 });
                }
            }

            if (members.length === 0) continue;
            const totalPoints = members.reduce((s, x) => s + (x.points || 0), 0);
            return { name: foundName || name, tag: foundTag, members, totalPoints };
        } catch {
            // try next candidate
        }
    }
    return null;
}

const CLAN_TAG_CACHE_TTL_MS = 30 * 60 * 1000;
const CLAN_PROFILE_CACHE_TTL_MS = 10 * 60 * 1000;
const CLAN_FAIL_CACHE_TTL_MS = 2 * 60 * 1000;
const clanTagCache = new Map(); // tagKey -> { at, value }
const clanProfileByNameCache = new Map(); // nameKey -> { at, value }
const clanProfileByTagCache = new Map(); // tagKey -> { at, value }

function readClanCache(cache, key, ttl) {
    const cached = cache.get(key);
    if (!cached) return undefined;
    const age = Date.now() - cached.at;
    if (cached.value ? age < ttl : age < CLAN_FAIL_CACHE_TTL_MS) return cached.value;
    return undefined;
}

/** Поиск имени клана по тегу через leaderboard сайта (dr_era5). */
export async function findClanByTag(tag, maxPages = 80) {
    const needle = clanKey(tag);
    if (!needle) return null;
    const cached = readClanCache(clanTagCache, needle, CLAN_TAG_CACHE_TTL_MS);
    if (cached !== undefined) return cached;

    const value = await findClanByTagUncached(needle, maxPages);
    clanTagCache.set(needle, { at: Date.now(), value });
    return value;
}

async function findClanByTagUncached(needle, maxPages) {
    for (let page = 1; page <= maxPages; page++) {
        try {
            const { data } = await http.get(`${SITE_EN}/getclansleaderboard/dif/_hist/page/${page}/sort/dr_era5`, {
                headers: warThunderHeaders('en-US,en;q=0.9'),
                validateStatus: s => s === 200,
            });
            const clans = data?.data || [];
            for (const c of clans) {
                if (clanKey(c.tag) === needle || clanKey(c.name) === needle) {
                    return { name: c.name, tag: String(c.tag || '').replace(/[^\p{L}\p{N}]/gu, ''), rawTag: c.tag };
                }
            }
            if (clans.length < 20 || !clans[clans.length - 1]?.astat?.dr_era5_hist) break;
            await new Promise(r => setTimeout(r, 150));
        } catch {
            break;
        }
    }
    return null;
}

function parseClanTitle(value) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    const match = text.match(/^\[([^\]]+)\]\s*(.+)$/);
    if (match) return { tag: match[1].trim(), name: match[2].trim() };
    return { tag: null, name: text || null };
}

function parseClanMemberDate(value) {
    const match = String(value || '').trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    if (!match) return null;
    const timestamp = Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]));
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

/**
 * Рейтинг полка по официальной формуле: сумма топ-20 личных рейтингов
 * плюс сумма остальных, делённая на 20. Значения как на странице клана.
 */
export function clanRatingFromMembers(members) {
    const ratings = (Array.isArray(members) ? members : [])
        .map(m => Number(m?.rating ?? m?.points))
        .filter(n => Number.isFinite(n) && n >= 0)
        .sort((a, b) => b - a);
    if (!ratings.length) return null;
    const top = ratings.slice(0, 20).reduce((sum, n) => sum + n, 0);
    const rest = ratings.slice(20).reduce((sum, n) => sum + n, 0);
    return Math.round(top + rest / 20);
}

/**
 * Страница клана warthunder.com: текущий рейтинг полка и личные рейтинги
 * всех участников. Это публичные данные, cookie не нужна.
 */
export async function fetchClanProfileByName(clanName) {
    const name = String(clanName || '').trim();
    if (!name) return null;
    const cacheKey = name.toLowerCase();
    const cached = readClanCache(clanProfileByNameCache, cacheKey, CLAN_PROFILE_CACHE_TTL_MS);
    if (cached !== undefined) return cached;

    const candidates = [name, name.replace(/\s+/g, '_')];
    const tried = new Set();
    let value = null;

    for (const candidate of candidates) {
        const slug = encodeURIComponent(candidate).replace(/%5F/gi, '_');
        if (tried.has(slug)) continue;
        tried.add(slug);
        try {
            const resp = await http.get(`${SITE_EN}/claninfo/${slug}`, {
                headers: warThunderHeaders('en-US,en;q=0.9'),
                validateStatus: s => s === 200,
            });
            const html = String(resp.data || '');
            if (html.length < 200) continue;

            const $ = cheerio.load(html);
            const parsedTitle = parseClanTitle($('.squadrons-info__title').first().text());
            const counters = $('.squadrons-counter__value').toArray()
                .map(el => parseInt(String($(el).text()).replace(/[^\d]/g, ''), 10))
                .filter(Number.isFinite);
            const squadronRating = counters.length ? counters[0] : null;

            const cells = $('.squadrons-members__table')
                .children('.squadrons-members__grid-item')
                .toArray()
                .map(el => String($(el).text()).replace(/\s+/g, ' ').trim());
            const members = [];
            let i = 0;
            // Пропускаем шапку таблицы до первой числовой ячейки (номер строки).
            while (i + 5 < cells.length && !/^\d+$/.test(cells[i])) i++;
            for (; i + 5 < cells.length; i += 6) {
                const nick = cells[i + 1];
                const ratingDigits = cells[i + 2].replace(/[^\d]/g, '');
                if (!nick || !ratingDigits) continue;
                const rating = parseInt(ratingDigits, 10);
                if (!Number.isFinite(rating)) continue;
                const activityDigits = cells[i + 3].replace(/[^\d]/g, '');
                members.push({
                    name: nick,
                    rating,
                    points: rating,
                    activity: activityDigits ? parseInt(activityDigits, 10) : null,
                    role: cells[i + 4] || null,
                    joinedAt: parseClanMemberDate(cells[i + 5]),
                });
            }

            if (!members.length && !Number.isFinite(squadronRating)) continue;
            value = {
                name: parsedTitle.name || name,
                tag: parsedTitle.tag || null,
                squadronRating: Number.isFinite(squadronRating)
                    ? squadronRating
                    : clanRatingFromMembers(members),
                members,
                source: 'warthunder',
                fetchedAt: Date.now(),
            };
            break;
        } catch {
            // пробуем следующий вариант написания имени
        }
    }

    clanProfileByNameCache.set(cacheKey, { at: Date.now(), value });
    return value;
}

/** Профиль клана по тегу: сначала находим имя в лидерборде, затем читаем страницу. */
export async function resolveClanProfileByTag(tag) {
    const needle = clanKey(tag);
    if (!needle) return null;
    const cached = readClanCache(clanProfileByTagCache, needle, CLAN_PROFILE_CACHE_TTL_MS);
    if (cached !== undefined) return cached;

    let value = null;
    try {
        const found = await findClanByTag(tag);
        if (found?.name) value = await fetchClanProfileByName(found.name);
    } catch {
        // ниже попробуем тег как имя клана
    }
    if (!value) {
        try {
            value = await fetchClanProfileByName(tag);
        } catch {
            value = null;
        }
    }
    if (value) {
        if (!value.tag) value.tag = tag;
        if (!value.name) value.name = tag;
    }

    clanProfileByTagCache.set(needle, { at: Date.now(), value });
    return value;
}
