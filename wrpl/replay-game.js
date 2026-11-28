// Построение объекта боя (в формате кэша data/replays) из распарсенного .wrpl.
// Данные берём как seshb0y/Bots: список боёв с сайта warthunder.com, реальные ники
// из списка, техника из спавнов в потоке реплея (fallback — crafts_info), названия
// и классы техники — из датамайна игры. Визуал бота при этом не меняется.

import { parseReplay, findSpawns, toHex16SessionId } from './index.js';
import { loadUnits, unitInfo, unitClassType } from './units.js';

function arr(x) {
    if (x == null) return [];
    return Array.isArray(x) ? x : [x];
}
function num(v, d = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
}
function str(v, d = '') {
    if (v == null) return d;
    return String(v);
}
function clean(s) {
    return str(s).replace(/\u0000/g, '').trim();
}
function stripTag(tag) {
    return clean(tag).replace(/[^\p{L}\p{N}]/gu, '');
}

function parseMissionName(missionName) {
    const raw = clean(missionName);
    if (!raw) return { mapName: '', missionMode: '' };
    const m = /^\[([^\]]+)\]\s*(.+)$/.exec(raw);
    if (m) return { missionMode: clean(m[1]), mapName: clean(m[2]) };
    return { mapName: raw, missionMode: '' };
}

function siteTeamPlayers(item, key) {
    const teams = item?.players || item?.teams || null;
    const raw = item?.[key]
        || (key === 'team_1' ? teams?.team_1 : teams?.team_2)
        || (key === 'team_1' ? teams?.team1 : teams?.team2)
        || [];
    return Array.isArray(raw) ? raw : (raw && typeof raw === 'object' ? Object.values(raw) : []);
}

/** Реальные ники из списка реплеев: у стримеров в results может быть фейковое имя. */
function collectSitePlayers(item, existing) {
    const out = [];
    const push = (p, team) => {
        if (!p || typeof p !== 'object') return;
        const uid = str(p.userId ?? p.uid ?? p.id ?? '');
        const name = clean(p.name ?? p.nick ?? p.username ?? '');
        if (!uid && !name) return;
        out.push({ uid, name, team });
    };
    for (const p of siteTeamPlayers(item, 'team_1')) push(p, 1);
    for (const p of siteTeamPlayers(item, 'team_2')) push(p, 2);

    if (!out.length && existing?.match) {
        for (const p of existing.match.winning_team?.players || []) push(p, 1);
        for (const p of existing.match.losing_team?.players || []) push(p, 2);
    }
    return out;
}

function majorityClanTag(players) {
    const counts = new Map();
    for (const p of players) {
        const tag = clean(p.clanTag || '');
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    let best = '', bestN = 0;
    for (const [tag, n] of counts) {
        if (n > bestN) { best = tag; bestN = n; }
    }
    return best;
}

// У стримеров тег скрыт: приписываем их к полку, который составляет большинство команды.
function fillHiddenTags(players) {
    for (const team of [1, 2]) {
        const teamPlayers = players.filter(p => num(p.team) === team);
        const top = majorityClanTag(teamPlayers);
        if (!top) continue;
        for (const p of teamPlayers) {
            if (!p.clanTag) p.clanTag = top;
        }
    }
}

function allDead(team) {
    return team.length > 0 && team.every(p => num(p.deaths) > 0);
}

/**
 * Победитель эвристикой, как в seshb0y/Bots, когда нет оценки рейтинга:
 * команда, у которой погибли все, проиграла. Если обе живые — победитель неизвестен.
 */
function inferWinnerTeam(t1, t2) {
    if (allDead(t1) && !allDead(t2)) return 2;
    if (allDead(t2) && !allDead(t1)) return 1;
    return 0;
}

function craftList(matchingInfo, uid) {
    const crafts = matchingInfo?.[uid]?.crafts_info;
    if (!crafts || typeof crafts !== 'object') return [];
    return Object.entries(crafts)
        .filter(([k]) => k !== '__array')
        .map(([, c]) => c)
        .filter(Boolean);
}

// В части реплеев matchingInfo пустой, зато полный сетап лежит в
// results.uiScriptsData.playersInfo. Собираем оба источника в один индекс.
function mergePlayerInfo(results) {
    const out = { ...(results?.matchingInfo || {}) };
    const info = results?.uiScriptsData?.playersInfo;
    const rows = Array.isArray(info) ? info : Object.values(info || {});
    for (const row of rows) {
        if (!row || row.id === undefined || row.id === null) continue;
        const uid = String(row.id);
        if (!out[uid]?.crafts_info && row.crafts_info) out[uid] = { ...(out[uid] || {}), ...row };
    }
    return out;
}

function craftUnitsByUid(playerInfo) {
    const out = new Map();
    for (const uid of Object.keys(playerInfo || {})) {
        const set = new Set();
        for (const craft of craftList(playerInfo, uid)) {
            const name = clean(craft?.name || '');
            if (name) set.add(name);
        }
        if (set.size) out.set(String(uid), set);
    }
    return out;
}

function makePlayer(p, siteNames, matchingInfo, spawned) {
    const uid = str(p.userId);
    const nick = clean(siteNames.get(uid) || p.name || '');
    const clanTag = clean(p.clanTag || '');
    const team = num(p.team, 0);

    const crafts = craftList(matchingInfo, uid);
    const mainCraft = crafts.find(c => c && !c.rankUnused) || crafts[0] || null;
    const unitId = clean(spawned.get(uid) || mainCraft?.name || '');
    const info = unitId ? unitInfo(unitId) : null;
    const cls = info?.cls || 'G';
    const typeInfo = unitClassType(cls);
    const vehicle = clean(info?.name || unitId || '—');

    // Полный сетап из окна результатов .wrpl: все слоты экипажа, а не только
    // машина первого спавна. Именно его показываем под ником на карточке боя.
    const units = [];
    const seenUnits = new Set();
    for (const craft of crafts) {
        const craftId = clean(craft?.name || '');
        if (!craftId || seenUnits.has(craftId)) continue;
        seenUnits.add(craftId);
        const craftInfo = unitInfo(craftId);
        const craftType = unitClassType(craftInfo?.cls || 'G');
        units.push({
            unitId: craftId,
            name: clean(craftInfo?.name || craftId),
            unitType: craftType.unitType,
            unitClass: craftType.unitClass,
            used: !craft?.rankUnused,
        });
    }
    // Старый/неполный results: сетапа нет — показываем хотя бы машину спавна.
    if (!units.length && unitId && unitId !== '—') {
        units.push({
            unitId,
            name: vehicle,
            unitType: typeInfo.unitType,
            unitClass: typeInfo.unitClass,
            used: true,
        });
    }

    const airKills = num(p.kills);
    const groundKills = num(p.groundKills);
    const navalKills = num(p.navalKills);

    return {
        nick: nick || (uid ? `uid:${uid}` : '?'),
        name: nick || '',
        uid,
        vehicle,
        unitId,
        unitType: typeInfo.unitType,
        unitClass: typeInfo.unitClass,
        units,
        kills: airKills + groundKills + navalKills,
        air_kills: airKills,
        ground_kills: groundKills,
        naval_kills: navalKills,
        assists: num(p.assists),
        captures: num(p.captureZone),
        deaths: num(p.deaths),
        score: num(p.score),
        teamKills: num(p.teamKills),
        team,
        clanTag,
    };
}

function buildPendingGame(sessionId, { parsed, item, existing, partsCount }) {
    const sitePlayers = collectSitePlayers(item, existing);
    if (!sitePlayers.length) return null;

    const toPending = (p, team) => ({
        nick: p.name || (p.uid ? `uid:${p.uid}` : '?'),
        name: p.name || '',
        uid: p.uid,
        vehicle: '—',
        unitId: '',
        unitType: '',
        unitClass: '',
        kills: 0,
        air_kills: 0,
        ground_kills: 0,
        naval_kills: 0,
        assists: 0,
        captures: 0,
        deaths: 0,
        score: 0,
        team,
        clanTag: '',
    });
    const t1 = sitePlayers.filter(p => p.team === 1).map(p => toPending(p, 1));
    const t2 = sitePlayers.filter(p => p.team === 2).map(p => toPending(p, 2));

    const oldMatch = existing?.match || {};
    const missionName = clean(item?.missionName ?? oldMatch.map_name ?? existing?.map_name ?? '');
    const { mapName, missionMode } = parseMissionName(missionName);
    const startTs = num(item?.startTime ?? parsed?.header?.startTime ?? oldMatch.starttime_unix ?? existing?.starttime_unix);
    const endTs = num(item?.endTime ?? oldMatch.endtime_unix ?? existing?.endtime_unix) || startTs;
    const winnerTag = clean(oldMatch.winner_tag ?? existing?.tag_name ?? '');
    const loserTag = clean(oldMatch.loser_tag ?? '');

    return {
        sessionId: String(sessionId),
        type: 'sqb',
        timestamp: endTs || startTs,
        starttime_unix: startTs,
        endtime_unix: endTs,
        duration: (endTs && startTs) ? Math.max(0, endTs - startTs) : 0,
        map_name: mapName || clean(oldMatch.map_name || 'unknown'),
        mission_mode: missionMode || clean(oldMatch.mission_mode || ''),
        players: sitePlayers.map(p => p.name).filter(Boolean).join(','),
        tag_name: winnerTag,
        _clanTags: Array.isArray(existing?._clanTags) ? existing._clanTags : [],
        _hasResults: false,
        _partsCount: partsCount,
        _userIds: sitePlayers.map(p => p.uid).filter(Boolean).sort(),
        source: 'wrpl',
        match: {
            map_name: mapName || clean(oldMatch.map_name || 'unknown'),
            mission_mode: missionMode || clean(oldMatch.mission_mode || ''),
            starttime_unix: startTs,
            endtime_unix: endTs || startTs,
            draw: Boolean(oldMatch.draw),
            winner_tag: winnerTag,
            loser_tag: loserTag,
            winning_squadron: clean(oldMatch.winning_squadron || ''),
            losing_squadron: clean(oldMatch.losing_squadron || ''),
            winning_team: { players: t1 },
            losing_team: { players: t2 },
        },
    };
}

/**
 * Преобразует результат parseReplay в объект game для data/replays и buildRegimentReport.
 * opts.item — элемент списка с сайта warthunder.com (реальные ники, карта, partsCount).
 * opts.existing — уже сохранённый бой (для backfill, когда results ещё не выложены).
 * opts.partsCount — номер последней части реплея.
 */
export async function parseReplayToGame(sessionId, opts = {}) {
    const item = opts.item || null;
    const existing = opts.existing || null;
    const partsCount = Number.isFinite(Number(opts.partsCount ?? item?.partsCount ?? existing?._partsCount))
        ? Number(opts.partsCount ?? item?.partsCount ?? existing?._partsCount)
        : null;

    let parsed = null;
    try {
        parsed = await parseReplay(sessionId, {
            partsCount,
            resultsOnly: true,
            freshLast: opts.freshLast !== false,
            timeout: opts.timeout,
        });
    } catch {
        parsed = null;
    }

    const results = parsed?.results || null;
    if (!results) return buildPendingGame(sessionId, { parsed, item, existing, partsCount });

    const rawPlayers = arr(results.player).filter(p => p && typeof p === 'object');
    if (!rawPlayers.length) return buildPendingGame(sessionId, { parsed, item, existing, partsCount });

    await loadUnits();

    const sitePlayers = collectSitePlayers(item, existing);
    const siteNames = new Map(sitePlayers.filter(p => p.uid).map(p => [p.uid, p.name]));
    const matchingInfo = mergePlayerInfo(results);
    const unitsByUid = craftUnitsByUid(matchingInfo);

    const userIds = rawPlayers.map(p => str(p.userId)).filter(Boolean);
    let spawned = new Map();
    if (partsCount != null && userIds.length) {
        try {
            spawned = await findSpawns(sessionId, partsCount, userIds, { unitsByUid });
        } catch {
            spawned = new Map();
        }
    }

    const players = rawPlayers.map(p => makePlayer(p, siteNames, matchingInfo, spawned));
    fillHiddenTags(players);

    // Рейтинги (если переданы сборщиком с игрового сервера).
    if (opts.playerRatings instanceof Map) {
        for (const p of players) {
            const value = opts.playerRatings.get(p.nick);
            if (typeof value === 'number') p.rating = value;
        }
    }
    if (opts.ratingDeltas instanceof Map) {
        for (const p of players) {
            const delta = opts.ratingDeltas.get(p.nick);
            if (typeof delta === 'number') p.rating_delta = delta;
        }
    }

    const t1 = players.filter(p => num(p.team) === 1);
    const t2 = players.filter(p => num(p.team) === 2);
    // Если в results нет team (старый формат) — делим по полкам, как раньше.
    if (!t1.length && !t2.length) {
        const byClan = new Map();
        for (const p of players) {
            const key = p.clanTag || '__none__';
            if (!byClan.has(key)) byClan.set(key, []);
            byClan.get(key).push(p);
        }
        const groups = [...byClan.values()].sort((a, b) => b.length - a.length);
        t1.push(...(groups[0] || []));
        t2.push(...(groups[1] || []));
    }

    const t1Tag = majorityClanTag(t1);
    const t2Tag = majorityClanTag(t2);

    let winnerTeam = num(opts.winnerTeam, 0);
    if (!winnerTeam) winnerTeam = inferWinnerTeam(t1, t2);
    const draw = opts.draw === true || (winnerTeam === 0 && allDead(t1) && allDead(t2));

    const winningPlayers = winnerTeam === 2 ? t2 : t1;
    const losingPlayers = winnerTeam === 2 ? t1 : t2;
    const winningTag = winnerTeam === 2 ? t2Tag : (winnerTeam === 1 ? t1Tag : (t1Tag || t2Tag));
    const losingTag = winnerTeam === 2 ? t1Tag : (winnerTeam === 1 ? t2Tag : (t2Tag || t1Tag));

    const winnerTag = clean(opts.winnerTag || winningTag);
    const loserTag = clean(opts.loserTag || losingTag);

    const missionName = clean(item?.missionName ?? existing?.match?.map_name ?? existing?.map_name ?? '');
    const parsedMission = parseMissionName(missionName);
    const mapName = parsedMission.mapName
        || clean(item?.missionName ?? parsed?.header?.level ?? existing?.map_name ?? 'unknown');
    const missionMode = parsedMission.missionMode
        || clean(parsed?.header?.battleClass ?? existing?.mission_mode ?? '');

    const startTs = num(item?.startTime ?? parsed?.header?.startTime ?? existing?.starttime_unix);
    const endTs = num(item?.endTime ?? existing?.endtime_unix)
        || (startTs ? startTs + Math.round(num(results.timePlayed)) : startTs);

    const clanTags = [
        winnerTag, loserTag, t1Tag, t2Tag,
        ...players.map(p => p.clanTag),
        ...(Array.isArray(existing?._clanTags) ? existing._clanTags : []),
    ].filter(Boolean);

    const game = {
        sessionId: String(sessionId),
        type: 'sqb',
        timestamp: endTs || startTs,
        starttime_unix: startTs,
        endtime_unix: endTs || startTs,
        duration: (endTs && startTs) ? Math.max(0, endTs - startTs) : 0,
        map_name: mapName,
        mission_mode: missionMode,
        players: players.map(p => p.nick).filter(Boolean).join(','),
        tag_name: winnerTag || t1Tag || t2Tag || '',
        _clanTags: [...new Set(clanTags)],
        _hasResults: true,
        _partsCount: partsCount,
        _userIds: [...new Set(userIds)].sort(),
        _hexSessionId: toHex16SessionId(sessionId) || '',
        source: 'wrpl',
        match: {
            map_name: mapName,
            mission_mode: missionMode,
            starttime_unix: startTs,
            endtime_unix: endTs || startTs,
            draw,
            winner_tag: winnerTag,
            loser_tag: loserTag,
            // embed сравнивает теги без «крылышек»: ┾NEXT┿ → NEXT
            winning_squadron: stripTag(winnerTag),
            losing_squadron: stripTag(loserTag),
            winning_team: { players: winningPlayers },
            losing_team: { players: losingPlayers },
        },
    };

    if (Array.isArray(opts.clanElo) && opts.clanElo.length) game.clanElo = opts.clanElo;
    return game;
}
