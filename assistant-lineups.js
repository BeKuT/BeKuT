// Составы полковых боёв для «Адъютанта».
// Берём последний бой полка из уже разобранных реплеев и очки участников
// с открытой страницы клана. Это не список участников, а именно сетап на бой.

import { getCachedGamesForClans, getSqbSessionRange } from './wt-api.js';
import { resolveClanProfileByTag, stripTagDecor } from './wrpl/site.js';

const CACHE_TTL_MS = 90 * 1000;
const FAIL_TTL_MS = 30 * 1000;
const PROFILE_TIMEOUT_MS = 8000;
const MAX_PLAYERS = 8;

const lineupCache = new Map();
const lineupInflight = new Map();

const STOP_WORDS = new Set([
    'полк', 'полка', 'полку', 'полком', 'полке', 'полки', 'полков', 'полкам', 'полками', 'полках',
    'полковой', 'полковая', 'полковое', 'полковые', 'полкового', 'полковому', 'полковым', 'полковом', 'полковую', 'полковых',
    'клан', 'клана', 'клану', 'кланом', 'клане', 'кланы', 'кланов',
    'состав', 'состава', 'составу', 'составом', 'составе', 'составы', 'составов', 'составам', 'составами', 'составах',
    'бой', 'боя', 'бою', 'боем', 'бое', 'бои', 'боев', 'боям', 'боями', 'боях',
    'сессия', 'сессии', 'сессию', 'сессией', 'сессий', 'сессиям', 'сессиями', 'сессиях',
    'сейчас', 'щас', 'какой', 'какая', 'какое', 'какие', 'каков', 'кто', 'что', 'где', 'когда',
    'у', 'в', 'на', 'и', 'или', 'для', 'по', 'про', 'о', 'об', 'мне', 'скажи', 'покажи', 'дай',
    'нужен', 'нужно', 'нужна', 'тег', 'тегом', 'название', 'названием',
    'игрок', 'игрока', 'игроку', 'игроком', 'игроке', 'игроки', 'игроков', 'игрокам', 'игроками', 'игроках',
    'участник', 'участника', 'участнику', 'участником', 'участнике', 'участники', 'участников',
    'список', 'списка', 'списку', 'списком', 'списке',
    'командир', 'командира', 'командиру', 'командиром', 'командире',
    'офицер', 'офицера', 'офицеру', 'офицером', 'офицере', 'офицеры', 'офицеров',
    'очки', 'очков', 'очкам', 'очками', 'очках', 'очко', 'очка', 'очку', 'очком',
    'рейтинг', 'рейтинга', 'рейтингу', 'рейтингом', 'рейтинге',
    'статистика', 'статистики', 'статистику', 'статистикой', 'статистике',
    'вступление', 'вступления', 'вступлении', 'вступить',
    'заявка', 'заявки', 'заявку', 'заявке', 'кабинет', 'кабинета', 'кабинете', 'тикет', 'тикета', 'тикете',
    'sqb', 'пб', 'вс', 'рб', 'аб', 'трб', 'арб',
]);

function normalizeText(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeKey(value) {
    return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function cleanQuery(value) {
    let query = String(value || '').trim();
    query = query.replace(/[?!.,;:]+$/g, '');
    query = query.replace(/^(?:игрока|игрок|пользователя|пользователь|полка|полку|полком|полке|клана|клану|клан)\s+/iu, '');
    query = query.replace(/\s+(?:в|из|на|по)\s+(?:полку|полка|85mm|85cm|85\s*мм|85\s*см).*$/iu, '');
    return query.trim();
}

/**
 * Достаёт тег/название полка из вопроса. Для «состав полка» без тега
 * возвращает пустую строку — вызывающий код подставит 85mm.
 */
export function extractClanQuery(message) {
    const raw = String(message || '');
    if (!raw.trim()) return '';

    const quoted = raw.match(/[«"“]([^»"”]{2,40})[»"”]/u);
    if (quoted?.[1]) {
        const query = cleanQuery(quoted[1]);
        if (query && !STOP_WORDS.has(normalizeKey(query))) return query;
    }

    const token = String.raw`[\p{L}\p{N}_#@.\-]{2,40}`;
    const patterns = [
        new RegExp(String.raw`(?:у|для|по|про|о|об)\s+(?:полк[а-яё]*|клан[а-яё]*)\s+(?:с\s+тегом\s+|под\s+тегом\s+|названием\s+)?(${token})`, 'iu'),
        new RegExp(String.raw`(?:полк[а-яё]*|клан[а-яё]*)\s+(?:с\s+тегом\s+|под\s+тегом\s+|названием\s+)?(${token})`, 'iu'),
        new RegExp(String.raw`(?:состав[а-яё]*|составы|бо[йя]|играл[а-яё]*|играет)\s+(?:полка\s+|клана\s+)?(${token})`, 'iu'),
        new RegExp(String.raw`(?:состав[а-яё]*|составы|бо[йя]|играл[а-яё]*|играет)\s+(?:у|для|по|про|о|об)\s+(${token})`, 'iu'),
    ];

    for (const pattern of patterns) {
        const match = raw.match(pattern);
        if (!match?.[1]) continue;
        const query = cleanQuery(match[1]);
        if (query && !STOP_WORDS.has(normalizeKey(query))) return query;
    }

    // 85mm / 85cm проверяем раньше латинских слов, иначе от «85cm»
    // остаётся только «cm».
    const numeric = raw.match(/\b\d{1,3}\s*(?:mm|cm)\b/iu);
    if (numeric) return numeric[0].replace(/\s+/g, '').toLowerCase();

    // Теги обычно латинские: Nrst, North_Steel, REIZ.
    const latin = raw.match(/[A-Za-z][A-Za-z0-9_#@.\-]{1,39}/g) || [];
    for (const value of latin) {
        const query = cleanQuery(value);
        if (query && !STOP_WORDS.has(normalizeKey(query))) return query;
    }

    return '';
}

export function wantsLineup(message) {
    const text = normalizeText(message);
    if (!text) return false;

    // Это вопросы о заявках и кабинете, а не о боевом составе.
    if (/(вступ|заявк|требован|кабинет|тикет)/.test(text)) return false;
    // Явно просят список участников, а не сетап на бой.
    if (/(участник|список|кто в полку|игроки полка)/.test(text)) return false;

    const battleIntent = /(полков|полковой|полковая|полковое|полковые|полковом|полковую|полк[а-я]*\s+бо[йя]|бо[йя]\s+полк|полковой\s+состав|состав\s+(?:в\s+)?полк|состав[а-я]*\s+(?:у|в|на|по)\s+(?:полк[а-я]*|клан[а-я]*)|состав\s+на\s+бо[йя]|последн[а-я]*\s+бо[йя]|текущ[а-я]*\s+бо[йя]|кто\s+игра[лт]|сессия|sqb)/.test(text);
    if (battleIntent) return true;

    if (extractClanQuery(message) && /(состав|бо[йя]|играл|играет|сессия)/.test(text)) return true;
    return false;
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

function formatNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function plural(count, one, few, many) {
    const value = Math.abs(Number(count)) % 100;
    const last = value % 10;
    if (value > 10 && value < 20) return many;
    if (last === 1) return one;
    if (last >= 2 && last <= 4) return few;
    return many;
}

function timeAgo(tsSec) {
    if (!tsSec) return '';
    const diff = Math.max(0, Math.floor(Date.now() / 1000 - Number(tsSec)));
    if (diff < 60) return 'только что';
    const minutes = Math.floor(diff / 60);
    if (minutes < 60) return `${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;
    const days = Math.floor(hours / 24);
    return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
}

function cleanText(value) {
    return String(value || '')
        .replace(/[\u0000-\u001f\u2400-\u243f\u25c7\u25ca\ue000-\uf8ff]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function cleanTeamName(value) {
    return cleanText(stripTagDecor(value || '')) || cleanText(value || '');
}

const AA_HINTS = ['spaa', 'anti-air', 'sam', 'pgz', 'zsu', 'gepard', 'pantsir', 'tunguska', 'strela', 'igla',
    'tor-', 'm163', 'm247', 'roland', 'crotale', 'rapier', 'starstreak', 'shilka', 'flak', 'ostwind',
    'wirbelwind', 'kugel', 'adats', 'otomatic', 'lav-ad', 'type 93', 'wz305', 'sidam', 'falcon',
    'za-35', 'veak', 'duster', '2s38', '2s6', 'santal', 'machbet', 'hq-17', 'cs/sa5'];
const HELI_HINTS = ['helicopter', 'ka-', 'mi-', 'ah-', 'uh-', 'ch-', 'sh-', 'nh-', 'apache', 'cobra',
    'blackhawk', 'gazelle', 'lynx', 'fennec', 'a-129', 'ec-665', 'z-10', 'z-19', 'z-9'];
const AIR_HINTS = ['f-', 'j-', 'mig', 'su-', 'jas', 'rafale', 'typhoon', 'gripen', 'eurofighter', 'f/a',
    'a-10', 'av-8', 'harrier', 'mirage', 'kfir', 'phantom', 'skyhawk', 'corsair', 'intruder', 'tornado',
    'jaguar', 'vautour', 'alpha jet', 'g.91', 'mb-339', 'yak-', 'la-', 'il-', 'tu-', 'pe-', 'bf-', 'fw-',
    'ju-', 'ki-', 'a6m', 'n1k', 'sea vixen', 'lightning', 'hunter', 'tempest', 'mystere', 'etendard'];

function playerCategory(player) {
    const type = String(player?.unitType || '').toLowerCase();
    const cls = String(player?.unitClass || '').toLowerCase();
    const name = String(player?.vehicle || '').toLowerCase();
    if (type === 'helicopter' || cls.includes('helicopter')) return 'H';
    if (type === 'aircraft') return 'F';
    if (cls.includes('spaa') || cls.includes('anti-air') || cls.includes('sam')) return 'AA';
    if (type === 'tank' || type === 'ship') return 'G';
    if (AA_HINTS.some(hint => name.includes(hint))) return 'AA';
    if (HELI_HINTS.some(hint => name.includes(hint))) return 'H';
    if (AIR_HINTS.some(hint => name.includes(hint))) return 'F';
    return 'G';
}

function buildTeamKeys(...values) {
    return new Set(values.flat().map(normalizeKey).filter(Boolean));
}

export function selectTeam(game, keys) {
    const match = game?.match || {};
    const winningPlayers = Array.isArray(match.winning_team?.players) ? match.winning_team.players : [];
    const losingPlayers = Array.isArray(match.losing_team?.players) ? match.losing_team.players : [];
    if (!winningPlayers.length && !losingPlayers.length) return null;

    const winningValues = [match.winning_squadron, match.winner_tag].filter(Boolean).map(normalizeKey);
    const losingValues = [match.losing_squadron, match.loser_tag].filter(Boolean).map(normalizeKey);
    const winningMatch = winningValues.some(value => keys.has(value));
    const losingMatch = losingValues.some(value => keys.has(value));

    const countClan = list => list.filter(player => keys.has(normalizeKey(player?.clanTag || player?.clan || ''))).length;
    const winningCount = countClan(winningPlayers);
    const losingCount = countClan(losingPlayers);

    if (winningMatch && !losingMatch) return { side: 'winning', players: winningPlayers };
    if (losingMatch && !winningMatch) return { side: 'losing', players: losingPlayers };
    if (winningCount || losingCount) {
        return winningCount >= losingCount
            ? { side: 'winning', players: winningPlayers }
            : { side: 'losing', players: losingPlayers };
    }
    if (winningMatch && losingMatch) {
        return winningPlayers.length >= losingPlayers.length
            ? { side: 'winning', players: winningPlayers }
            : { side: 'losing', players: losingPlayers };
    }
    return null;
}

export function gameTimestamp(game) {
    const match = game?.match || {};
    return Number(match.endtime_unix || match.end_time || game?.endtime_unix || game?.timestamp || game?.time || 0);
}

function displayName(profile, gamesTag, query) {
    const name = cleanText(profile?.name || '');
    const tag = cleanText(stripTagDecor(profile?.tag || gamesTag || ''));
    if (name && tag && normalizeKey(name) !== normalizeKey(tag)) return `${name} (${tag})`;
    return name || tag || query;
}

function pointsFor(profile) {
    const map = new Map();
    for (const member of profile?.members || []) {
        const key = normalizeKey(member?.name);
        if (key) map.set(key, Number(member?.points) || 0);
    }
    return map;
}

function buildGameSnapshot({ game, selection, profile, query, session }) {
    const match = game?.match || {};
    const ts = gameTimestamp(game);
    const map = cleanText(match.map_name || game?.map_name || 'неизвестно');
    const mode = cleanText(match.mission_mode || game?.mission_mode || '');
    const winnerName = cleanTeamName(match.winning_squadron || match.winner_tag);
    const loserName = cleanTeamName(match.losing_squadron || match.loser_tag);
    const draw = Boolean(match.draw);
    const opponent = draw
        ? (winnerName || loserName || 'соперником')
        : selection.side === 'winning'
            ? (loserName || 'соперником')
            : (winnerName || 'соперником');
    const result = draw ? 'draw' : selection.side === 'winning' ? 'win' : 'loss';
    const resultLabel = draw
        ? `ничья с ${opponent}`
        : result === 'win'
            ? `победа над ${opponent}`
            : `поражение от ${opponent}`;

    const points = pointsFor(profile);
    const players = selection.players.map(player => {
        const nick = cleanText(player?.nick || player?.name || '?') || '?';
        return {
            nick,
            vehicle: cleanText(player?.vehicle || player?.vehicle_name || '—') || '—',
            unitId: cleanText(player?.unitId || '') || '',
            category: playerCategory(player),
            points: points.has(normalizeKey(nick)) ? points.get(normalizeKey(nick)) : null,
        };
    });

    const order = { F: 0, H: 0, AA: 1, G: 2 };
    players.sort((a, b) => (order[a.category] - order[b.category]) || 0);

    let air = 0;
    let aa = 0;
    let ground = 0;
    let totalPoints = 0;
    for (const player of players) {
        if (player.category === 'F' || player.category === 'H') air += 1;
        else if (player.category === 'AA') aa += 1;
        else ground += 1;
        if (player.points != null) totalPoints += player.points;
    }

    const inSession = Boolean(session && ts > 0 && ts >= session.fromTs && ts <= session.toTs);
    return {
        id: String(game?.sessionId || ''),
        timestamp: ts,
        map,
        mode,
        result,
        resultLabel,
        opponent,
        players,
        air,
        aa,
        ground,
        totalPoints,
        inSession,
    };
}

function rosterSignature(players) {
    return (Array.isArray(players) ? players : [])
        .map(player => normalizeKey(player?.nick || player?.name || ''))
        .filter(Boolean)
        .sort()
        .join('|');
}

// Один и тот же состав может сыграть несколько боёв подряд — на странице
// и в ответе помощника оставляем только первую (самую свежую) такую запись.
export function buildLineupSnapshots(games, keys, profile, query, session) {
    const keySet = keys instanceof Set ? keys : buildTeamKeys(keys);
    const snapshots = [];
    const seenRosters = new Set();
    for (const game of Array.isArray(games) ? games : []) {
        const selection = selectTeam(game, keySet);
        if (!selection || !selection.players.length) continue;
        const signature = rosterSignature(selection.players);
        if (signature && seenRosters.has(signature)) continue;
        if (signature) seenRosters.add(signature);
        snapshots.push(buildGameSnapshot({ game, selection, profile, query, session }));
    }
    return snapshots;
}

export async function loadClanLineups(query, options = {}) {
    const limit = Math.max(1, Math.min(20, Number(options.limit) || 8));
    const profile = options.profile !== undefined
        ? options.profile
        : await withTimeout(
            Promise.resolve(resolveClanProfileByTag(query)).catch(() => null),
            PROFILE_TIMEOUT_MS
        );

    const queries = [...new Set(
        [query, options.altQuery, profile?.tag, profile?.name]
            .map(value => String(value || '').trim())
            .filter(Boolean)
    )];
    const session = getSqbSessionRange();
    // Берём с запасом: одинаковые составы отбрасываются, и после этого
    // должно остаться до limit разных составов.
    const fetchLimit = Math.max(limit, Math.min(200, limit * 12));
    const cached = queries.length
        ? await getCachedGamesForClans(queries, fetchLimit, { allowStale: true })
        : { games: [], tags: [] };
    const keys = buildTeamKeys(queries);
    const snapshots = buildLineupSnapshots(cached.games, keys, profile, query, session);
    const games = snapshots.slice(0, limit);

    return {
        query,
        profile,
        queries,
        session,
        games,
        rawGames: cached.games.length,
        cachedTag: cached.tags?.[0] || null,
    };
}

function buildLineupText({ snapshot, profile, query, session, inSession }) {
    const name = displayName(profile, null, query);
    const ago = timeAgo(snapshot.timestamp);
    const sessionWord = session?.active ? 'текущей сессии' : 'последней сессии';
    const header = inSession
        ? `В ${sessionWord} у ${name} последний полковой бой${ago ? ` ${ago}` : ''}: ${snapshot.map}${snapshot.mode ? `, ${snapshot.mode}` : ''}, ${snapshot.resultLabel}, ${snapshot.air}F/${snapshot.aa}AA/${snapshot.ground}G.`
        : `В ${sessionWord} у ${name} боёв нет. Последний полковой бой${ago ? ` ${ago}` : ''}: ${snapshot.map}${snapshot.mode ? `, ${snapshot.mode}` : ''}, ${snapshot.resultLabel}, ${snapshot.air}F/${snapshot.aa}AA/${snapshot.ground}G.`;

    const shown = snapshot.players.slice(0, MAX_PLAYERS);
    const lines = shown.map(player => {
        const score = player.points != null ? ` — ${formatNumber(player.points)}` : '';
        return `${player.nick} — ${player.vehicle}${score}`;
    });
    if (snapshot.players.length > shown.length) {
        lines.push(`…и ещё ${snapshot.players.length - shown.length}`);
    }

    const footer = session?.label
        ? (inSession ? `Сессия ${session.label}.` : `Текущая сессия: ${session.label}.`)
        : '';
    const text = [header, ...lines, footer].filter(Boolean).join('\n');
    const speech = inSession
        ? `У ${name} в текущей сессии последний бой: ${snapshot.map}, ${snapshot.resultLabel}. Состав из ${snapshot.players.length} игроков — в чате.`
        : `В текущей сессии у ${name} боёв нет. Последний бой: ${snapshot.map}, ${snapshot.resultLabel}. Состав — в чате.`;

    return { text, speech, data: true, ok: true };
}

function failureText(query, profile) {
    if (profile) {
        const name = displayName(profile, profile.tag, query);
        return {
            text: `По полку ${name} не вижу недавних полковых боёв. Если он играл, попробуйте через пару минут или посмотрите статистику полка на сайте.`,
            speech: `По полку ${name} пока нет недавних полковых боёв. Попробуйте через пару минут.`,
            data: true,
            ok: false,
        };
    }
    return {
        text: `Не нашла полк «${query}» в недавних полковых боях. Проверьте тег или название — например, Nrst или 85mm.`,
        speech: `Не нашла полк ${query} в недавних полковых боях. Проверьте тег или название.`,
        data: true,
        ok: false,
    };
}

async function buildLineupAnswer(query) {
    const data = await loadClanLineups(query, { limit: 8 });

    if (!data.games.length) {
        if (data.rawGames > 0) {
            return {
                text: `Не смогла определить состав ${query} в последнем бою. Проверьте тег полка — например, Nrst или 85mm.`,
                speech: `Не смогла определить состав ${query} в последнем бою. Проверьте тег полка.`,
                data: true,
                ok: false,
            };
        }
        return failureText(query, data.profile);
    }

    const inSessionGames = data.games.filter(game => game.inSession);
    const candidates = inSessionGames.length ? inSessionGames : data.games;
    return buildLineupText({
        snapshot: candidates[0],
        profile: data.profile,
        query,
        session: data.session,
        inSession: inSessionGames.length > 0,
    });
}

export async function answerLineupQuestion(message, options = {}) {
    if (!wantsLineup(message)) return null;

    const fallback = normalizeKey(options.defaultQuery) === '85cm' ? '85cm' : '85mm';
    const query = extractClanQuery(message) || fallback;
    const key = normalizeKey(query) || fallback;
    const now = Date.now();
    const cached = lineupCache.get(key);
    if (cached && now - cached.at < (cached.value?.ok ? CACHE_TTL_MS : FAIL_TTL_MS)) {
        return cached.value;
    }
    if (lineupInflight.has(key)) return lineupInflight.get(key);

    const task = buildLineupAnswer(query)
        .then(value => {
            lineupCache.set(key, { at: Date.now(), value });
            return value;
        })
        .catch(error => {
            console.warn('Assistant lineup error:', error.message);
            return failureText(query, null);
        })
        .finally(() => {
            lineupInflight.delete(key);
        });

    lineupInflight.set(key, task);
    return task;
}
