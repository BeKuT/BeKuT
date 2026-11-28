// Публичные данные полков для «Адъютанта».
// Берём только то, что открыто на странице клана: командир, роли, состав и очки.
// Кэш не даёт внешнему сайту влиять на скорость каждого ответа.

import { resolveClanProfileByTag } from './wrpl/site.js';

const SQUADRON_TAGS = ['85mm', '85cm'];
const CACHE_TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 2 * 60 * 1000;
const LOAD_TIMEOUT_MS = 12000;

let squadronCache = { at: 0, data: [] };
let squadronFailedAt = 0;
let squadronInflight = null;

export function normalizeAssistantText(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function roleLabel(role) {
    const key = String(role || '').trim().toLowerCase();
    if (key === 'commander') return 'Командир';
    if (key === 'deputy') return 'Заместитель командира';
    if (key === 'officer') return 'Офицер';
    if (key === 'sergeant') return 'Сержант';
    if (key === 'private') return 'Рядовой';
    if (key === 'recruit') return 'Новобранец';
    return 'Участник';
}

function normalizeProfile(tag, profile) {
    if (!profile || !Array.isArray(profile.members)) return null;
    const members = profile.members
        .map(member => {
            const nick = String(member?.name || '').trim();
            const points = Number(member?.rating ?? member?.points);
            if (!nick || !Number.isFinite(points)) return null;
            const role = String(member?.role || '').trim().toLowerCase() || 'private';
            return {
                nick,
                points,
                role,
                roleLabel: roleLabel(role),
                activity: Number.isFinite(Number(member?.activity)) ? Number(member.activity) : null,
                joinedAt: member?.joinedAt || null,
            };
        })
        .filter(Boolean)
        .sort((a, b) => b.points - a.points || a.nick.localeCompare(b.nick));
    if (!members.length) return null;
    return {
        tag,
        name: String(profile.name || tag).trim(),
        rating: Number.isFinite(Number(profile.squadronRating)) ? Number(profile.squadronRating) : null,
        memberCount: members.length,
        members,
        fetchedAt: Number(profile.fetchedAt) || Date.now(),
    };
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

export async function loadAssistantSquadrons() {
    const now = Date.now();
    if (squadronCache.data.length && squadronCache.at && now - squadronCache.at < CACHE_TTL_MS) {
        return squadronCache.data;
    }
    if (squadronCache.data.length && squadronFailedAt && now - squadronFailedAt < FAIL_TTL_MS) {
        return squadronCache.data;
    }
    if (squadronInflight) return squadronInflight;

    squadronInflight = (async () => {
        try {
            const results = await Promise.allSettled(
                SQUADRON_TAGS.map(tag => withTimeout(resolveClanProfileByTag(tag), LOAD_TIMEOUT_MS))
            );
            const data = [];
            results.forEach((result, index) => {
                if (result.status !== 'fulfilled') return;
                const normalized = normalizeProfile(SQUADRON_TAGS[index], result.value);
                if (normalized) data.push(normalized);
            });
            if (data.length === SQUADRON_TAGS.length) {
                squadronCache = { at: Date.now(), data };
                squadronFailedAt = 0;
            } else if (data.length) {
                // Частичный ответ лучше пустого, но через пару минут пробуем снова.
                squadronCache = { at: 0, data };
                squadronFailedAt = Date.now();
            } else {
                squadronFailedAt = Date.now();
            }
            return data.length ? data : squadronCache.data;
        } catch {
            squadronFailedAt = Date.now();
            return squadronCache.data;
        } finally {
            squadronInflight = null;
        }
    })();

    return squadronInflight;
}

export function buildAssistantSquadronContext(squadrons) {
    return (Array.isArray(squadrons) ? squadrons : []).map(squadron => ({
        tag: squadron.tag,
        name: squadron.name,
        rating: squadron.rating,
        memberCount: squadron.memberCount,
        members: squadron.members.map(member => ({
            nick: member.nick,
            points: member.points,
            role: member.roleLabel,
        })),
    }));
}

export function wantsSquadronData(message) {
    const text = normalizeAssistantText(message);
    if (!text) return false;
    // Общие вопросы о сайте и вступлении не требуют состава.
    if (text.includes('вступ') || text.includes('заявк') || text.includes('требован')
        || text.includes('кабинет') || text.includes('тикет')) {
        return false;
    }
    if (/(?:о|про)\s+(?:сайте|себе|кабинете|заявке|вступлении|тикетах)/.test(text)) {
        return false;
    }
    if (text.includes('85mm') || text.includes('85 mm') || text.includes('85cm') || text.includes('85 cm')) {
        return true;
    }
    return [
        'командир', 'команд', 'офицер', 'заместител', 'состав', 'участник',
        'игрок', 'очк', 'балл', 'рейтинг', 'статистик', 'ник', 'позывн',
        'кадров', 'численност', 'сколько человек', 'список', 'кто в полку',
        'кто такой', 'кто такая', 'что знаешь о', 'найди', 'поищи', 'профиль',
        'расскажи о', 'лучшие', 'сильнейшие',
    ].some(word => text.includes(word));
}

function selectTargets(squadrons, text) {
    const wantsMm = text.includes('85mm') || text.includes('85 mm') || text.includes('основн');
    const wantsCm = text.includes('85cm') || text.includes('85 cm')
        || text.includes('85см') || text.includes('85 см')
        || text.includes('кадров') || text.includes('кадет');
    if (wantsMm && !wantsCm) return squadrons.filter(squadron => squadron.tag === '85mm');
    if (wantsCm && !wantsMm) return squadrons.filter(squadron => squadron.tag === '85cm');
    return squadrons;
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

function pointsLabel(points) {
    return `${formatNumber(points)} ${plural(points, 'очко', 'очка', 'очков')}`;
}

function memberRoleLabel(member) {
    return String(member?.roleLabel || member?.role || 'Участник');
}

function memberRoleCode(member) {
    const role = String(member?.roleCode || member?.role || '').trim().toLowerCase();
    if (role === 'commander' || role === 'командир') return 'commander';
    if (role === 'deputy' || role === 'заместитель командира' || role === 'заместитель') return 'deputy';
    if (role === 'officer' || role === 'офицер') return 'officer';
    if (role === 'sergeant' || role === 'сержант') return 'sergeant';
    if (role === 'private' || role === 'рядовой') return 'private';
    if (role === 'recruit' || role === 'новобранец') return 'recruit';
    return role;
}

function memberLine(entry) {
    return `${entry.member.nick} — ${memberRoleLabel(entry.member).toLowerCase()} в ${entry.squadron.tag}, ${pointsLabel(entry.member.points)}`;
}

function memberShort(entry) {
    return `${entry.member.nick} (${entry.squadron.tag}, ${formatNumber(entry.member.points)})`;
}

function normalizeNick(value) {
    return normalizeAssistantText(value);
}

function messageContainsNick(message, nick) {
    const normalizedMessage = normalizeAssistantText(message);
    const normalizedNick = normalizeNick(nick);
    if (!normalizedMessage || !normalizedNick) return false;
    if (normalizedNick.length >= 3 && ` ${normalizedMessage} `.includes(` ${normalizedNick} `)) return true;
    const compactMessage = normalizedMessage.replace(/\s+/g, '');
    const compact = normalizedNick.replace(/\s+/g, '');
    return compact.length >= 6 && compactMessage.includes(compact);
}

function extractNickCandidate(message) {
    const raw = String(message || '').trim();
    const patterns = [
        /(?:сколько|скок)\s+(?:очков|очка|баллов|балла|рейтинга|рейтинг)\s+(?:у\s+)?(?:игрока\s+|пользователя\s+)?(.+)$/iu,
        /(?:очки|очков|рейтинг|баллы|статистика|статы|профиль)\s+(?:у\s+)?(?:игрока\s+|пользователя\s+)?(.+)$/iu,
        /(?:найди|поищи|покажи|что\s+знаешь\s+о|расскажи\s+о|кто\s+такой|кто\s+такая)\s+(.+)$/iu,
    ];
    for (const pattern of patterns) {
        const match = raw.match(pattern);
        if (!match?.[1]) continue;
        const candidate = match[1]
            .replace(/[?!.,;:]+$/g, '')
            .replace(/^(?:игрока|пользователя|игрок|пользователь)\s+/iu, '')
            .replace(/^(?:с|под)\s+ником\s+/iu, '')
            .replace(/\s+(?:в|из)\s+(?:полку|полка|85mm|85cm|85\s*мм|85\s*см).*$/iu, '')
            .trim();
        if (candidate) return candidate;
    }
    return '';
}

const TOPIC_CANDIDATES = new Set([
    'сайт', 'сайте', 'себе', 'полк', 'полка', 'полке', 'полку', 'вступление', 'вступлении',
    'заявка', 'заявке', 'кабинет', 'кабинете', 'статистика', 'статистике',
    'игра', 'игре', 'война', 'войне', 'турнир', 'турнире', 'полки', 'полках',
    'игрок', 'игрока', 'пользователь', 'пользователя',
    '85mm', '85cm', '85 мм', '85 см',
]);

function wantsPlayerSearch(message) {
    const text = normalizeAssistantText(message);
    if (!text) return false;
    return ['очк', 'балл', 'рейтинг', 'статистик', 'ник', 'позывн', 'профиль',
        'кто такой', 'кто такая', 'найди', 'поищи', 'расскажи о', 'что знаешь о', 'сколько у']
        .some(word => text.includes(word));
}

function wantsSpecificPlayer(message) {
    const text = normalizeAssistantText(message);
    if (!text) return false;
    const candidate = normalizeAssistantText(extractNickCandidate(message));
    if (candidate && TOPIC_CANDIDATES.has(candidate)) return false;
    const playerMarker = ['очк', 'балл', 'рейтинг', 'статистик', 'ник', 'позывн', 'профиль',
        'найди игрока', 'поищи игрока', 'сколько у']
        .some(word => text.includes(word));
    if (!playerMarker) return false;
    const groupMarker = ['состав', 'полк', 'командир', 'офицер', 'участники', 'игроки',
        'список', 'сколько человек', 'численност', 'больше всего', 'лучш', 'топ',
        'сильнейш', 'первое место', 'у меня', 'мой', 'моя', 'мои', 'мне']
        .some(word => text.includes(word));
    return !groupMarker;
}

function dedupeEntries(entries) {
    const seen = new Set();
    return entries
        .filter(entry => {
            const key = `${entry.squadron.tag}|${normalizeNick(entry.member.nick)}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .sort((a, b) => b.member.points - a.member.points || a.member.nick.localeCompare(b.member.nick));
}

function findPlayers(squadrons, message) {
    const exact = [];
    for (const squadron of squadrons) {
        for (const member of squadron.members) {
            if (messageContainsNick(message, member.nick)) {
                exact.push({ squadron, member });
            }
        }
    }
    const uniqueExact = dedupeEntries(exact);
    if (uniqueExact.length) return { exact: uniqueExact, partial: [] };

    if (!wantsPlayerSearch(message)) return { exact: [], partial: [] };
    const candidate = extractNickCandidate(message);
    const needle = normalizeNick(candidate);
    if (needle.length < 3) return { exact: [], partial: [] };
    const compactNeedle = needle.replace(/\s+/g, '');
    const partial = [];
    for (const squadron of squadrons) {
        for (const member of squadron.members) {
            const nick = normalizeNick(member.nick);
            if (!nick) continue;
            const compact = nick.replace(/\s+/g, '');
            const matched = (nick.length >= 3 && (nick.includes(needle) || needle.includes(nick)))
                || (compact.length >= 4 && (compact.includes(compactNeedle) || compactNeedle.includes(compact)));
            if (matched) partial.push({ squadron, member });
        }
    }
    return { exact: [], partial: dedupeEntries(partial).slice(0, 6) };
}

function playerText(exact) {
    if (exact.length === 1) return `${memberLine(exact[0])}.`;
    return `Нашла в составах: ${exact.map(memberLine).join('; ')}.`;
}

function partialText(partial) {
    if (partial.length === 1) {
        return `Возможно, Вы про ${memberLine(partial[0])}. Если ник другой, уточните написание.`;
    }
    return `Нашла несколько похожих: ${partial.map(memberShort).join(', ')}. Уточните ник или полк.`;
}

function notFoundText(targets) {
    const tags = targets.length ? targets.map(squadron => squadron.tag).join(' и ') : '85mm и 85cm';
    const place = targets.length > 1 ? `составах ${tags}` : `составе ${tags}`;
    return `Не нашла такой ник в ${place}. Проверьте написание — регистр и спецсимволы важны.`;
}

function deputyText(targets) {
    return targets.map(squadron => {
        const deputy = squadron.members.find(member => memberRoleCode(member) === 'deputy');
        return deputy
            ? `В ${squadron.tag} заместитель командира — ${deputy.nick}.`
            : `В ${squadron.tag} заместитель командира в списке не указан.`;
    }).join(' ');
}

function commanderText(targets, includeOfficers) {
    return targets.map(squadron => {
        const commander = squadron.members.find(member => memberRoleCode(member) === 'commander');
        const deputy = squadron.members.find(member => memberRoleCode(member) === 'deputy');
        const officers = squadron.members.filter(member => memberRoleCode(member) === 'officer');
        let line = commander
            ? `В ${squadron.tag} командир — ${commander.nick}`
            : `В ${squadron.tag} командир в списке не указан`;
        if (deputy) line += `, заместитель — ${deputy.nick}`;
        if (includeOfficers) {
            if (officers.length) {
                const names = officers.slice(0, 8).map(member => member.nick).join(', ');
                line += `. Офицеры: ${names}`;
            } else {
                line += '. Офицеры в списке не указаны';
            }
        }
        return `${line}.`;
    }).join(' ');
}

function countsText(targets) {
    return targets.map(squadron => {
        const members = `${formatNumber(squadron.memberCount)} ${plural(squadron.memberCount, 'участник', 'участника', 'участников')}`;
        return `В ${squadron.tag} ${members}.`;
    }).join(' ');
}

function ratingText(targets) {
    return targets.map(squadron => (
        squadron.rating != null
            ? `Рейтинг ${squadron.tag} — ${formatNumber(squadron.rating)}.`
            : `Рейтинг ${squadron.tag} сейчас не указан.`
    )).join(' ');
}

function rosterText(targets) {
    const parts = targets.map(squadron => {
        const limit = targets.length > 1 ? 3 : 8;
        const top = squadron.members.slice(0, limit)
            .map(member => `${member.nick} — ${formatNumber(member.points)}`)
            .join(', ');
        const members = `${formatNumber(squadron.memberCount)} ${plural(squadron.memberCount, 'участник', 'участника', 'участников')}`;
        const rating = squadron.rating != null ? `, рейтинг полка ${formatNumber(squadron.rating)}` : '';
        return top
            ? `В ${squadron.tag} ${members}${rating}. Топ по очкам: ${top}.`
            : `В ${squadron.tag} ${members}${rating}.`;
    });
    const suffix = targets.length > 1
        ? ' Полные списки — в разделе статистики на сайте.'
        : ' Полный состав — в разделе статистики на сайте.';
    return `${parts.join(' ')}${suffix}`;
}

export function answerSquadronQuestion(message, squadrons) {
    if (!Array.isArray(squadrons) || !squadrons.length) return null;
    const text = normalizeAssistantText(message);
    if (!text) return null;
    // Вопросы о вступлении, заявках и кабинете не подменяем составом.
    if (text.includes('вступ') || text.includes('заявк') || text.includes('требован')
        || text.includes('кабинет') || text.includes('тикет')) {
        return null;
    }
    // Личный рейтинг и очки смотрят в кабинете, а не в публичном составе.
    if (/(?:мой|моя|мои|у меня|мне)\s+(?:рейтинг|очк|стат|профил)/.test(text)) return null;
    // «85mm или 85cm?» — это вопрос о разнице полков, а не запрос состава.
    const mentionsMm = text.includes('85mm') || text.includes('85 mm');
    const mentionsCm = text.includes('85cm') || text.includes('85 cm');
    const dataWords = ['очк', 'состав', 'командир', 'офицер', 'игрок', 'участник',
        'рейтинг', 'статистик', 'ник', 'список'].some(word => text.includes(word));
    if (mentionsMm && mentionsCm && text.includes('или') && !dataWords) return null;

    const targets = selectTargets(squadrons, text);
    if (!targets.length) {
        return {
            text: `Сейчас у меня есть данные только по ${squadrons.map(squadron => squadron.tag).join(' и ')}.`,
            data: true,
        };
    }

    const players = findPlayers(targets, message);
    if (players.exact.length) return { text: playerText(players.exact), data: true };
    if (players.partial.length) return { text: partialText(players.partial), data: true };
    if (wantsSpecificPlayer(message)) return { text: notFoundText(targets), data: true };

    const commanderIntentText = text.replace(/заместител[\p{L}]*\s+командира?/gu, ' ');
    const wantsCommander = commanderIntentText.includes('командир') || commanderIntentText.includes('команд');
    const wantsOfficers = text.includes('офицер');
    const wantsDeputy = text.includes('заместител');
    if (wantsDeputy && !wantsCommander && !wantsOfficers) {
        return { text: deputyText(targets), data: true };
    }
    if (wantsCommander || wantsOfficers || wantsDeputy) {
        return { text: commanderText(targets, wantsOfficers), data: true };
    }
    if (text.includes('сколько человек') || text.includes('сколько участников')
        || text.includes('сколько игроков') || text.includes('численност')) {
        return { text: countsText(targets), data: true };
    }
    if (text.includes('рейтинг') || text.includes('очки полка') || text.includes('очков у полка')
        || text.includes('место в')) {
        return { text: ratingText(targets), data: true };
    }
    if (text.includes('состав') || text.includes('участник') || text.includes('игрок')
        || text.includes('список') || text.includes('кто в полку') || text.includes('лучшие')
        || text.includes('сильнейшие') || text.includes('статистик') || text.includes('очк')
        || text.includes('полк') || text.includes('85mm') || text.includes('85cm')
        || text.includes('85 мм') || text.includes('85 см')) {
        return { text: rosterText(targets), data: true };
    }
    if (/^(?:кто такой|кто такая|расскажи о|что знаешь о)/.test(text)) {
        return {
            text: 'Не возьмусь ответить точно. Если это ник игрока 85mm или 85cm — уточни написание, я проверю состав.',
            data: true,
        };
    }
    return null;
}
