// ============================================================
// replay-image.js — карточка боя для команды /реплей
// Победители слева (зелёные), проигравшие справа (красные),
// в центре — карта боя с маршрутами техники.
// ============================================================
import { loadCanvas, roundRect, fitText, font } from './regiment-image.js';

// Декодированные картинки (иконки, фон, карта) переиспользуем между
// отрисовками: один и тот же Buffer → один decoded Image.
const decodedImageCache = new WeakMap();

async function loadImageCached(loadImage, buffer) {
    if (!buffer) return null;
    const cached = decodedImageCache.get(buffer);
    if (cached) return cached;
    try {
        const img = await loadImage(buffer);
        decodedImageCache.set(buffer, img);
        return img;
    } catch {
        return null;
    }
}

// WebP поддерживается не всеми сборками node-canvas. Проверяем один раз
// на крошечной картинке и при отсутствии кодировщика откатываемся на PNG.
let cardEncoding = null;

function isWebpBuffer(buf) {
    return Boolean(buf && buf.length > 12
        && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
        && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50);
}

function detectCardEncoding(createCanvas) {
    if (cardEncoding) return cardEncoding;
    try {
        const probe = createCanvas(2, 2).toBuffer('image/webp', 80);
        cardEncoding = isWebpBuffer(probe)
            ? { mime: 'image/webp', ext: 'webp' }
            : { mime: 'image/png', ext: 'png' };
    } catch {
        cardEncoding = { mime: 'image/png', ext: 'png' };
    }
    return cardEncoding;
}

export const REPLAY_MAP_NAMES_RU = {
    'Advance to the Rhine': 'Наступление на Рейн',
    'Abandoned Factory': 'Заброшенный завод',
    'Alaska': 'Аляска',
    'American Desert': 'Американская пустыня',
    'Aral Sea': 'Аральское море',
    'Arctic': 'Арктика',
    'Attica': 'Аттика',
    'Ardennes': 'Арденны',
    'Ash River': 'Пепельная река',
    'Berlin': 'Берлин',
    'Breslau': 'Бреслау',
    'Cargo Port': 'Грузовой порт',
    'Carpathians': 'Карпаты',
    'Eastern Europe': 'Восточная Европа',
    'El Alamein': 'Эль-Аламейн',
    'European Province': 'Европейская провинция',
    'Fire Arc': 'Огненная дуга',
    'Finland': 'Финляндия',
    'Flanders': 'Фландрия',
    'Frozen Pass': 'Ледяной перевал',
    'Fulda': 'Фульда',
    'Golden Quarry': 'Золотой карьер',
    'Ground Zero': 'Эпицентр',
    'Hurtgen Forest': 'Хюртгенский лес',
    'Iberian Castle': 'Иберийский замок',
    'Japan': 'Япония',
    'Jungle': 'Джунгли',
    'Karelia': 'Карелия',
    'Kuban': 'Кубань',
    'Kursk': 'Курск',
    'Laizhou Bay': 'Залив Лайчжоу',
    'Maginot Line': 'Линия Мажино',
    'Malta': 'Мальта',
    'Middle East': 'Ближний Восток',
    'Mozdok': 'Моздок',
    'Normandy': 'Нормандия',
    'North Port': 'Северный порт',
    'Poland': 'Польша',
    'Port Novorossiysk': 'Порт Новороссийск',
    'Pradesh': 'Прадеш',
    'Red Desert': 'Красная пустыня',
    'Rocky Canyon': 'Скалистый каньон',
    'Sands of Sinai': 'Пески Синая',
    'Seversk-13': 'Северск-13',
    'Sinai': 'Синай',
    'Smolensk': 'Смоленск',
    'South Africa': 'Южная Африка',
    'Spaceport': 'Космодром',
    'Stalingrad': 'Сталинград',
    'Sun City': 'Сан-Сити',
    'Sweden': 'Швеция',
    'Test Site — 2271': 'Испытательный полигон-2271',
    'Test Site-2271': 'Испытательный полигон-2271',
    'Tunisia': 'Тунис',
    'Volokolamsk': 'Волоколамск',
    'Wallonia': 'Валлония',
    'White Rock Fortress': 'Крепость Белая Скала',
};

const REPLAY_MODE_NAMES_RU = {
    'Domination': 'Превосходство',
    'Conquest': 'Захват',
    'Battle': 'Битва',
    'Break': 'Прорыв',
    'Assault': 'Штурм',
    'air_ground_Conq': 'Превосходство (авиа + наземка)',
};

export function replayMapNameRu(name) {
    const raw = String(name || '').trim();
    if (!raw) return 'Неизвестная карта';
    if (REPLAY_MAP_NAMES_RU[raw]) return REPLAY_MAP_NAMES_RU[raw];
    const lower = raw.toLowerCase();
    for (const [en, ru] of Object.entries(REPLAY_MAP_NAMES_RU)) {
        if (en.toLowerCase() === lower) return ru;
    }
    return raw;
}

function replayModeRu(mode) {
    const raw = String(mode || '').trim();
    if (!raw) return '';
    const lower = raw.toLowerCase();
    for (const [en, ru] of Object.entries(REPLAY_MODE_NAMES_RU)) {
        if (en.toLowerCase() === lower) return ru;
    }
    return raw;
}

// Время боя в МСК (UTC+3) без зависимости от таймзоны машины
function replayMskTime(unixSec) {
    const ts = Number(unixSec);
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const d = new Date((ts + 3 * 3600) * 1000);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

function replayDurationText(startTs, endTs, fallbackSec) {
    let sec = Number(endTs) - Number(startTs);
    if (!Number.isFinite(sec) || sec <= 0) sec = Number(fallbackSec) || 0;
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function replayStripTag(value) {
    return String(value || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
}

// Теги из API бывают с декоративными символами (╍ATAKD╎, ╆REIZ╇) —
// для карточки оставляем только буквы и цифры.
function replayDisplayTag(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    const cleaned = raw
        .replace(/^[^\p{L}\p{N}]+/u, '')
        .replace(/[^\p{L}\p{N}]+$/u, '')
        .trim();
    return cleaned || raw;
}

// Рейтинг полка в этом бою: { start, end, delta }.
// game.clanElo приходит из локального парсера, extraClanElo — со страницы WT.
function replayEloRange(game, tag, extraClanElo = null) {
    const target = replayStripTag(tag);
    if (!target) return null;
    for (const item of [...(game.clanElo || []), ...(Array.isArray(extraClanElo) ? extraClanElo : [])]) {
        if (replayStripTag(item.tag) !== target) continue;
        const start = Number(item.start);
        const end = Number(item.end);
        if (Number.isFinite(start) && Number.isFinite(end)) {
            return { start, end, delta: end - start };
        }
    }
    return null;
}

// Личный рейтинг игрока: { start, end, delta }.
// rating_delta (если сохранён) → player.elo из боя → данные с сайта WT.
function replayPlayerEloRange(player, elo) {
    const start = Number(player?.elo?.start);
    const end = Number(player?.elo?.end);
    if (Number.isFinite(start) && Number.isFinite(end) && start > 0 && end > 0) {
        return { start, end, delta: end - start };
    }

    const uid = player?.uid != null ? String(player.uid) : '';
    const fromUid = uid ? elo?.players?.get(uid) : null;
    if (fromUid) {
        const s = Number(fromUid.start);
        const e = Number(fromUid.end);
        if (Number.isFinite(s) && Number.isFinite(e)) return { start: s, end: e, delta: e - s };
    }

    const nickRaw = String(player?.nick || '').trim();
    const nick = nickRaw.replace(/\s+/g, ' ').toLowerCase();
    const fromNick = nick ? (elo?.byNick?.get(nick) || elo?.byNick?.get(nickRaw.toLowerCase())) : null;
    if (fromNick) {
        const s = Number(fromNick.start);
        const e = Number(fromNick.end);
        if (Number.isFinite(s) && Number.isFinite(e)) return { start: s, end: e, delta: e - s };
    }

    const direct = player?.rating_delta;
    if (typeof direct === 'number' && Number.isFinite(direct)) return { delta: direct };

    return null;
}

function replaySignedDelta(range) {
    if (!range || !Number.isFinite(range.delta)) return '';
    const delta = Math.round(range.delta);
    return (delta > 0 ? '+' : '') + delta;
}

/**
 * Рисует карточку боя для /реплей.
 * @param {Object} params
 * @param {Object} params.game           нормализованный реплей (normalizeReplay)
 * @param {Buffer|null} params.mapImage  карта боя с маршрутами — рисуется в центре карточки
 * @param {Map<string, Buffer>|Object} params.icons  uid → PNG иконки техники
 * @param {'winners'|'losers'|null} params.allySide  за кого играл выбранный полк
 * @param {Object|null} params.elo       рейтинги из локальной истории/страницы WT
 * @param {Buffer|null} params.backgroundImage  фото локации для фона
 * @returns {Promise<{ buffer: Buffer, ext: string }|null>}
 */
export async function renderReplayCardImage({ game, mapImage = null, icons = null, allySide = null, elo = null, backgroundImage = null }) {
    const lib = await loadCanvas();
    if (!lib) return null;
    if (!game || !game.match) return null;
    const { createCanvas, loadImage } = lib;

    const WIDTH = 1800;
    const HEIGHT = 940;
    const PAD = 24;
    const COL_W = 536;
    const COL_TOP = 88;
    const COL_BOTTOM = 800;
    const BAND_Y = 812;

    // карта разъездов — по центру, между колонками составов
    const MAP_W = 640;
    const MAP_H = COL_BOTTOM - COL_TOP - 8;
    const MAP_X = Math.round((WIDTH - MAP_W) / 2);
    const MAP_Y = COL_TOP + 4;

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');

    // ---- базовый фон (карта нарисуется поверх, когда загрузится) ----
    ctx.fillStyle = '#101114';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // ---- заранее грузим картинки (иконки + карта) ----
    const iconImages = new Map();
    if (icons) {
        const entries = icons instanceof Map ? [...icons.entries()] : Object.entries(icons);
        await Promise.all(entries.map(async ([uid, buffer]) => {
            const img = await loadImageCached(loadImage, buffer);
            if (img) iconImages.set(String(uid), img);
        }));
    }

    let mapImg = await loadImageCached(loadImage, mapImage);

    // Фон «вид с лица спектора» — только пейзажная фотография локации.
    // Тактическую карту (с маршрутами или без) фоном не подставляем:
    // пользователь видит на фоне чужой разъезд, и кажется, что карта не та.
    const bgImg = await loadImageCached(loadImage, backgroundImage);

    // ---- фон на всю карточку: приглушённый и затемнённый ----
    if (bgImg) {
        const scale = Math.max(WIDTH / bgImg.width, HEIGHT / bgImg.height);
        const dw = bgImg.width * scale;
        const dh = bgImg.height * scale;

        ctx.save();
        try {
            // слегка приглушаем цвет и свет: фото должно читаться, но не спорить с картой
            ctx.filter = 'grayscale(0.5) brightness(1.0)';
        } catch { /* старые версии node-canvas без фильтров */ }
        ctx.drawImage(bgImg, (WIDTH - dw) / 2, (HEIGHT - dh) / 2, dw, dh);
        ctx.restore();

        // затемняем фон, чтобы текст и карточки читались
        ctx.fillStyle = 'rgba(10,11,13,0.30)';
        ctx.fillRect(0, 0, WIDTH, HEIGHT);

        // по краям затемняем сильнее — там колонки команд
        const sideShade = ctx.createLinearGradient(0, 0, WIDTH, 0);
        sideShade.addColorStop(0, 'rgba(10,11,13,0.38)');
        sideShade.addColorStop(0.30, 'rgba(10,11,13,0)');
        sideShade.addColorStop(0.70, 'rgba(10,11,13,0)');
        sideShade.addColorStop(1, 'rgba(10,11,13,0.38)');
        ctx.fillStyle = sideShade;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
    } else {
        // Нейтральный фон без карты и маршрутов.
        const fallback = ctx.createRadialGradient(
            WIDTH / 2, HEIGHT * 0.42, 60,
            WIDTH / 2, HEIGHT * 0.42, WIDTH * 0.7
        );
        fallback.addColorStop(0, '#1b1d22');
        fallback.addColorStop(0.55, '#141519');
        fallback.addColorStop(1, '#0d0e11');
        ctx.fillStyle = fallback;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }

    // Выбранный полк всегда зелёный, соперник — красный.
    const winnerColor = allySide === 'losers' ? '#ED4245' : '#57F287';
    const loserColor = allySide === 'losers' ? '#57F287' : '#ED4245';

    // ---- шапка ----
    ctx.fillStyle = 'rgba(10,11,13,0.55)';
    ctx.fillRect(0, 0, WIDTH, 72);

    // акцентная полоса сверху в цветах команд
    const topGradient = ctx.createLinearGradient(0, 0, WIDTH, 0);
    topGradient.addColorStop(0, winnerColor);
    topGradient.addColorStop(1, loserColor);
    ctx.fillStyle = topGradient;
    ctx.fillRect(0, 0, WIDTH, 4);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = font(30, true);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('РЕПЛЕЙ БОЯ', PAD, 40);

    ctx.textAlign = 'right';
    ctx.font = font(16, false);
    ctx.fillStyle = '#949ba4';
    ctx.fillText('War Thunder · Полковые бои', WIDTH - PAD, 40);

    ctx.fillStyle = '#3f4147';
    ctx.fillRect(PAD, 72, WIDTH - PAD * 2, 2);

    // Категория техники для счётчиков и сортировки.
    // Сначала тип/класс из боя, если их нет — угадываем по названию техники.
    const vehicleTypeByName = (vehicle) => {
        const v = String(vehicle || '').toLowerCase();
        const aa = ['pantsir', 'gepard', 'tunguska', 'zsu', 'strela', 'igla', 'tor-m', 'tor m1', 'ztor', 'avenger', 'm163', 'm247', 'roland', 'crotale', '9k', 'sa-', 'rapier', 'starstreak', 'laurent', 'shilka', 'flak', 'ostwind', 'wirbelwind', 'kugel', 'ibis', 'deriva', 'laza', 'vtor', '2s6', '2s38', 'chapparal', 'adats', 'otomatic', 'lav-ad', 'type 93', 'pgz', 'wz305', 'sidam', 'falcon', 'za-35', 'za35', 'veak', 'duster'];
        const air = ['f-', 'j-', 'mig', 'su-', 'jas', 'rafale', 'typhoon', 'gripen', 'eurofighter', 'f/a', 'f-15', 'f-16', 'f-14', 'f-18', 'f-22', 'f-35', 'a-10', 'su-25', 'av-8', 'harrier', 'mirage', 'dagger', 'kfir', 'phantom', 'skyhawk', 'corsair', 'intruder', 'tornado', 'jaguar', 'hunter', 'mystere', 'vautour', 'helicopter', 'ka-', 'mi-', 'ah-', 'uh-', 'ch-', 'sh-', 'nh-', 'apache', 'cobra', 'blackhawk', 'gazelle', 'lynx', 'fennec', 'rq-', 'mq-', 'reaper', 'predator'];
        for (const k of aa) if (v.includes(k)) return 'AA';
        for (const k of air) if (v.includes(k)) return 'F';
        return 'G';
    };

    const unitCategory = (p) => {
        const type = String(p?.unitType || '').toLowerCase();
        const cls = String(p?.unitClass || '').toLowerCase();
        if (type === 'helicopter' || cls.includes('helicopter')) return 'H';
        if (type === 'aircraft') return 'F';
        if (cls.includes('spaa') || cls.includes('anti-air') || cls.includes('sam')) return 'AA';
        if (type === 'tank' || type === 'ship') return 'G';
        return vehicleTypeByName(p?.vehicle);
    };
    const countersText = (players) => {
        let air = 0, aa = 0, ground = 0;
        for (const p of players) {
            const c = unitCategory(p);
            if (c === 'F' || c === 'H') air++;
            else if (c === 'AA') aa++;
            else ground++;
        }
        return air + 'F ' + aa + 'AA ' + ground + 'G';
    };

    // ---- колонка команды ----
    const drawKd = (right, y, kills, deaths, labelY, dim = false) => {
        const kTxt = String(Math.max(0, Math.floor(Number(kills) || 0)));
        const dTxt = String(Math.max(0, Math.floor(Number(deaths) || 0)));
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.font = font(18, true);

        ctx.fillStyle = dim ? '#87595b' : '#ED4245';
        ctx.fillText(dTxt, right, y);
        const dW = ctx.measureText(dTxt).width;

        ctx.fillStyle = dim ? '#54575d' : '#6d6f78';
        ctx.fillText('/', right - dW - 5, y);
        const sW = ctx.measureText('/').width;

        ctx.fillStyle = dim ? '#5d6f63' : '#57F287';
        ctx.fillText(kTxt, right - dW - sW - 9, y);

        ctx.font = font(10, true);
        ctx.fillStyle = dim ? '#54575d' : '#949ba4';
        ctx.fillText('К / С', right, labelY);
    };

    const drawColumn = (x, players, color, label, eloRange) => {
        // лёгкая подложка под колонкой: фон-фото должен просвечивать
        ctx.fillStyle = 'rgba(13,14,17,0.34)';
        roundRect(ctx, x - 8, COL_TOP - 14, COL_W + 16, COL_BOTTOM - COL_TOP + 18, 16);
        ctx.fill();

        // счётчики техники и вердикт — справа вверху
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.font = font(13, true);
        ctx.fillStyle = '#949ba4';
        ctx.fillText(countersText(players), x + COL_W, COL_TOP + 8);
        ctx.fillStyle = label.verdict === 'ПОБЕДА'
            ? '#57F287'
            : label.verdict === 'ПОРАЖЕНИЕ'
                ? '#ED4245'
                : '#949ba4';
        ctx.fillText(label.verdict, x + COL_W, COL_TOP + 28);

        // тег + изменение рейтинга + начальный/конечный рейтинг полка
        ctx.textAlign = 'left';
        ctx.font = font(24, true);
        const headerW = COL_W - 250; // справа счётчики техники и вердикт
        const deltaText = replaySignedDelta(eloRange);
        const rangeText = eloRange
            && Number.isFinite(eloRange.start)
            && Number.isFinite(eloRange.end)
            ? Math.round(eloRange.start) + ' \u2192 ' + Math.round(eloRange.end)
            : '';

        ctx.font = font(20, true);
        const deltaW = deltaText ? ctx.measureText(deltaText).width : 0;
        ctx.font = font(15, false);
        const rangeW = rangeText ? ctx.measureText(rangeText).width : 0;

        ctx.font = font(24, true);
        const tagMaxW = Math.max(40, headerW - (deltaText ? deltaW + 10 : 0) - (rangeText ? rangeW + 8 : 0));
        const tagText = fitText(ctx, label.tag || '—', tagMaxW);
        ctx.fillStyle = color;
        ctx.fillText(tagText, x + 12, COL_TOP + 21);
        const tagW = ctx.measureText(tagText).width;

        let infoX = x + 12 + tagW + 10;
        if (deltaText) {
            ctx.font = font(20, true);
            ctx.fillStyle = eloRange.delta > 0 ? '#57F287' : eloRange.delta < 0 ? '#ED4245' : '#949ba4';
            ctx.fillText(deltaText, infoX, COL_TOP + 22);
            infoX += deltaW + 8;
        }
        if (rangeText) {
            ctx.font = font(15, false);
            ctx.fillStyle = '#949ba4';
            ctx.fillText(rangeText, infoX, COL_TOP + 23);
        }

        // Порядок как в бою: сначала авиация/вертолёты, потом ЗСУ, потом танки.
        const categoryRank = (p) => {
            const category = unitCategory(p);
            if (category === 'F' || category === 'H') return 0;
            if (category === 'AA') return 1;
            return 2;
        };
        const sorted = [...players].sort((a, b) => categoryRank(a) - categoryRank(b));

        // строки игроков
        const rowStart = COL_TOP + 54;
        const rowsArea = COL_BOTTOM - rowStart;
        const count = Math.max(1, sorted.length);
        const rowH = Math.min(90, Math.floor(rowsArea / count));
        const cardH = Math.max(58, rowH - 6);

        sorted.forEach((player, i) => {
            const y = rowStart + i * rowH;

            // У погибших игроков (deaths > 0) приглушаем подложку строки.
            const isDead = Math.max(0, Math.floor(Number(player.deaths) || 0)) > 0;
            const isWinner = color === '#57F287';

            // подложка карточки: прозрачная, чтобы был виден фон
            ctx.fillStyle = isDead ? 'rgba(10,11,13,0.32)' : 'rgba(10,11,13,0.10)';
            roundRect(ctx, x, y, COL_W, cardH, 12);
            ctx.fill();

            // обводка по краям цветом команды: зелёная у союзников, красная у противника
            ctx.strokeStyle = isDead
                ? (isWinner ? 'rgba(87,242,135,0.24)' : 'rgba(237,66,69,0.24)')
                : color;
            ctx.lineWidth = 2;
            roundRect(ctx, x + 1, y + 1, COL_W - 2, cardH - 2, 11);
            ctx.stroke();

            // компактная иконка техники слева (не на всю карточку)
            const thumbW = Math.round((cardH - 14) * 2.1);
            const thumbH = cardH - 14;
            const tx = x + 14;
            const ty = y + 7;
            ctx.save();
            roundRect(ctx, tx, ty, thumbW, thumbH, 8);
            ctx.clip();
            const img = iconImages.get(String(player.uid));
            if (img) {
                const scale = Math.max(thumbW / img.width, thumbH / img.height);
                const dw = img.width * scale;
                const dh = img.height * scale;
                ctx.globalAlpha = isDead ? 0.45 : 1;
                ctx.drawImage(img, tx + (thumbW - dw) / 2, ty + (thumbH - dh) / 2, dw, dh);
                ctx.globalAlpha = 1;
            } else {
                ctx.fillStyle = '#2b2d31';
                ctx.fillRect(tx, ty, thumbW, thumbH);
                ctx.fillStyle = '#6d6f78';
                ctx.font = font(11, true);
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('НЕТ ФОТО', tx + thumbW / 2, ty + thumbH / 2);
            }
            ctx.restore();

            // тонкая рамка иконки
            ctx.strokeStyle = 'rgba(255,255,255,0.08)';
            ctx.lineWidth = 1;
            roundRect(ctx, tx + 0.5, ty + 0.5, thumbW - 1, thumbH - 1, 8);
            ctx.stroke();

            // номер слота поверх иконки — у погибших приглушён
            ctx.save();
            if (isDead) ctx.globalAlpha = 0.45;
            ctx.fillStyle = color;
            roundRect(ctx, tx + 5, ty + 5, 22, 22, 6);
            ctx.fill();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = font(13, true);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(String(i + 1), tx + 16, ty + 16);
            ctx.restore();

            // ник, изменение рейтинга и начальный/конечный рейтинг игрока
            const textX = tx + thumbW + 14;
            const textW = Math.max(60, x + COL_W - 84 - textX);
            const eloRange = replayPlayerEloRange(player, elo);
            const deltaText = replaySignedDelta(eloRange);
            const rangeText = eloRange
                && Number.isFinite(eloRange.start)
                && Number.isFinite(eloRange.end)
                ? Math.round(eloRange.start) + ' \u2192 ' + Math.round(eloRange.end)
                : '';

            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            ctx.font = font(15, true);
            const deltaW = deltaText ? ctx.measureText(deltaText).width : 0;
            ctx.font = font(13, false);
            const rangeW = rangeText ? ctx.measureText(rangeText).width : 0;
            const reserve = (deltaText ? deltaW + 8 : 0) + (rangeText ? rangeW + 6 : 0);
            const nickMaxW = Math.max(40, textW - reserve);

            ctx.font = font(20, true);
            const nickText = fitText(ctx, player.nick || '?', nickMaxW);
            ctx.fillStyle = isDead ? '#8a8e95' : '#ffffff';
            ctx.fillText(nickText, textX, y + cardH * 0.34);

            const nickW = ctx.measureText(nickText).width;
            let infoX = textX + nickW + 8;

            if (deltaText) {
                ctx.font = font(15, true);
                ctx.fillStyle = isDead
                    ? '#6d7178'
                    : (eloRange.delta > 0 ? '#57F287' : eloRange.delta < 0 ? '#ED4245' : '#949ba4');
                ctx.fillText(deltaText, infoX, y + cardH * 0.34 + 1);
                infoX += deltaW + 6;
            }
            if (rangeText) {
                ctx.font = font(13, false);
                ctx.fillStyle = isDead ? '#5f636a' : '#949ba4';
                ctx.fillText(fitText(ctx, rangeText, Math.max(0, textX + textW - infoX)), infoX, y + cardH * 0.34 + 2);
            }

            ctx.font = font(14, false);
            ctx.fillStyle = isDead ? '#63676e' : '#b5bac1';
            ctx.fillText(fitText(ctx, player.vehicle || '—', textW), textX, y + cardH * 0.70);

            drawKd(x + COL_W - 14, y + cardH * 0.38, player.kills, player.deaths, y + cardH * 0.72, isDead);
        });
    };

    const match = game.match;
    const winners = match.winning_team?.players || [];
    const losers = match.losing_team?.players || [];
    const draw = Boolean(match.draw);

    const winnerTag = replayDisplayTag(match.winner_tag || match.winning_squadron) || 'Команда 1';
    const loserTag = replayDisplayTag(match.loser_tag || match.losing_squadron) || 'Команда 2';

    // Выбранный полк всегда зелёный, соперник — красный (цвета заданы выше).
    drawColumn(
        PAD,
        winners,
        winnerColor,
        { tag: winnerTag, verdict: draw ? 'НИЧЬЯ' : 'ПОБЕДА' },
        replayEloRange(game, winnerTag, elo?.clanElo)
    );
    drawColumn(
        WIDTH - PAD - COL_W,
        losers,
        loserColor,
        { tag: loserTag, verdict: draw ? 'НИЧЬЯ' : 'ПОРАЖЕНИЕ' },
        replayEloRange(game, loserTag, elo?.clanElo)
    );

    // ---- карта разъездов по центру ----
    // Если рендер маршрутов недоступен, показываем пейзажный кадр локации,
    // но не карту другого боя.
    const mapPanelImg = mapImg || bgImg;
    if (mapPanelImg) {
        ctx.save();
        // тень под панелью, чтобы карта «лежала» над фоном
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 26;
        ctx.shadowOffsetY = 8;
        ctx.fillStyle = '#17181b';
        roundRect(ctx, MAP_X, MAP_Y, MAP_W, MAP_H, 18);
        ctx.fill();
        ctx.restore();

        ctx.save();
        roundRect(ctx, MAP_X, MAP_Y, MAP_W, MAP_H, 18);
        ctx.clip();

        const scale = Math.max(MAP_W / mapPanelImg.width, MAP_H / mapPanelImg.height);
        const dw = mapPanelImg.width * scale;
        const dh = mapPanelImg.height * scale;
        ctx.drawImage(
            mapPanelImg,
            MAP_X + (MAP_W - dw) / 2,
            MAP_Y + (MAP_H - dh) / 2,
            dw,
            dh
        );

        // лёгкий виньет: края панели темнее, центр (маршруты) светлее
        const vignette = ctx.createRadialGradient(
            MAP_X + MAP_W / 2, MAP_Y + MAP_H / 2, MAP_H * 0.28,
            MAP_X + MAP_W / 2, MAP_Y + MAP_H / 2, MAP_H * 0.72
        );
        vignette.addColorStop(0, 'rgba(10,11,13,0)');
        vignette.addColorStop(1, 'rgba(10,11,13,0.34)');
        ctx.fillStyle = vignette;
        ctx.fillRect(MAP_X, MAP_Y, MAP_W, MAP_H);
        ctx.restore();

        ctx.strokeStyle = '#4a4d54';
        ctx.lineWidth = 2;
        roundRect(ctx, MAP_X + 1, MAP_Y + 1, MAP_W - 2, MAP_H - 2, 17);
        ctx.stroke();
    } else {
        // Внешняя карта/пейзаж могут быть недоступны — оставляем аккуратную
        // тактическую заглушку вместо пустого прямоугольника.
        const blankMap = ctx.createLinearGradient(MAP_X, MAP_Y, MAP_X + MAP_W, MAP_Y + MAP_H);
        blankMap.addColorStop(0, '#1a2025');
        blankMap.addColorStop(.5, '#12171c');
        blankMap.addColorStop(1, '#19191d');

        ctx.save();
        ctx.fillStyle = blankMap;
        roundRect(ctx, MAP_X, MAP_Y, MAP_W, MAP_H, 18);
        ctx.fill();
        ctx.save();
        roundRect(ctx, MAP_X, MAP_Y, MAP_W, MAP_H, 18);
        ctx.clip();

        ctx.strokeStyle = 'rgba(190,205,215,0.055)';
        ctx.lineWidth = 1;
        for (let x = MAP_X + 36; x < MAP_X + MAP_W; x += 36) {
            ctx.beginPath();
            ctx.moveTo(x, MAP_Y);
            ctx.lineTo(x, MAP_Y + MAP_H);
            ctx.stroke();
        }
        for (let y = MAP_Y + 36; y < MAP_Y + MAP_H; y += 36) {
            ctx.beginPath();
            ctx.moveTo(MAP_X, y);
            ctx.lineTo(MAP_X + MAP_W, y);
            ctx.stroke();
        }

        const centerX = MAP_X + MAP_W / 2;
        const centerY = MAP_Y + MAP_H / 2 - 26;
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1.5;
        [42, 72, 104].forEach(radius => {
            ctx.beginPath();
            ctx.arc(centerX, centerY, radius, 0, Math.PI * 2);
            ctx.stroke();
        });
        ctx.beginPath();
        ctx.moveTo(centerX - 120, centerY);
        ctx.lineTo(centerX + 120, centerY);
        ctx.moveTo(centerX, centerY - 120);
        ctx.lineTo(centerX, centerY + 120);
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.beginPath();
        ctx.arc(centerX, centerY, 4, 0, Math.PI * 2);
        ctx.fill();

        const placeholderMapName = replayMapNameRu(match.map_name || game.map_name);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = font(15, true);
        ctx.fillStyle = '#c3c8ce';
        ctx.fillText('КАРТА И МАРШРУТЫ НЕ ЗАГРУЗИЛИСЬ', centerX, centerY + 150);
        ctx.font = font(14, false);
        ctx.fillStyle = '#818892';
        ctx.fillText(fitText(ctx, placeholderMapName, MAP_W - 56), centerX, centerY + 178);
        ctx.restore();

        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 2;
        roundRect(ctx, MAP_X + 1, MAP_Y + 1, MAP_W - 2, MAP_H - 2, 17);
        ctx.stroke();
        ctx.restore();
    }

    // ---- нижняя полоса: слева карта и режим, справа дата и длительность ----
    const mapTitle = replayMapNameRu(match.map_name || game.map_name);
    const modeTitle = replayModeRu(match.mission_mode || game.mission_mode);
    const bandY = BAND_Y;

    ctx.fillStyle = 'rgba(10,11,13,0.78)';
    ctx.fillRect(0, bandY, WIDTH, HEIGHT - bandY);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    ctx.font = font(36, true);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(fitText(ctx, mapTitle, WIDTH / 2 - PAD * 2), PAD + 10, bandY + 16);

    if (modeTitle) {
        ctx.font = font(16, true);
        ctx.fillStyle = '#949ba4';
        ctx.fillText(modeTitle, PAD + 12, bandY + 62);
    }

    const dateText = replayMskTime(match.starttime_unix || game.starttime_unix || game.timestamp);
    const durText = replayDurationText(
        match.starttime_unix || game.starttime_unix,
        match.endtime_unix || game.endtime_unix,
        game.duration
    );

    ctx.textAlign = 'right';
    ctx.font = font(20, true);
    ctx.fillStyle = '#e3e5e8';
    ctx.fillText(dateText ? dateText + ' МСК' : '—', WIDTH - PAD - 10, bandY + 18);

    const metaParts = ['длительность ' + durText];
    if (game.cluster) metaParts.push(String(game.cluster).toUpperCase());
    ctx.font = font(16, false);
    ctx.fillStyle = '#949ba4';
    ctx.fillText(metaParts.join(' · '), WIDTH - PAD - 10, bandY + 54);

    // WebP весит в ~10 раз меньше PNG — карточка быстрее загружается в Discord.
    const encoding = detectCardEncoding(createCanvas);
    return {
        buffer: canvas.toBuffer(encoding.mime, encoding.mime === 'image/webp' ? 90 : undefined),
        ext: encoding.ext,
    };
}
