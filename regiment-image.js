// ============================================================
// regiment-image.js — рисует список игроков полка в PNG
// (чтобы весь состав влезал в одну картинку без лимитов Discord)
// ============================================================
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

let canvasLib = null;      // модуль @napi-rs/canvas или false
let fontFamily = 'sans-serif';
let fallbackFontFamilies = [];
let tagFontFamily = '';    // шрифт с «крылышками» полковых тегов

// Ищем шрифт с кириллицей: сначала свой из репозитория (работает в контейнере
// Railway, где системных шрифтов нет), затем системный Windows → Linux → macOS.
const FONT_CANDIDATES = [
    {
        regular: path.join(MODULE_DIR, 'assets', 'fonts', 'DejaVuSans.ttf'),
        bold: path.join(MODULE_DIR, 'assets', 'fonts', 'DejaVuSans-Bold.ttf'),
        family: 'DejaVu Sans'
    },
    { regular: 'C:/Windows/Fonts/segoeui.ttf', bold: 'C:/Windows/Fonts/segoeuib.ttf', family: 'Segoe UI' },
    { regular: 'C:/Windows/Fonts/arial.ttf', bold: 'C:/Windows/Fonts/arialbd.ttf', family: 'Arial' },
    { regular: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', bold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', family: 'DejaVu Sans' },
    { regular: '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf', bold: '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', family: 'Liberation Sans' },
    { regular: '/System/Library/Fonts/Supplemental/Arial.ttf', bold: '/System/Library/Fonts/Supplemental/Arial Bold.ttf', family: 'Arial' },
];

// CJK-ники (китайские/японские/корейские) в War Thunder — обычное дело.
// DejaVu не содержит иероглифов, поэтому подключаем fallback-шрифты.
// Свои шрифты лежат в репозитории: в контейнере Railway системных нет,
// и без них ники превращались в квадратики. Дополнительно закрываем
// распространённые «украшения» ников: тибетские ༺༻/༒, математические
// буквы, яванский ꧁꧂, тайский ๛, кхмерский ប, лаосский ຈ и деванагари.
const FONT_DIR = path.join(MODULE_DIR, 'assets', 'fonts');
// В War Thunder рамки полковых тегов — это не картинки, а глифы
// box-drawing/стрелок из игрового шрифта. Подключаем его отдельным
// семейством только для тегов: в нём нет латиницы, поэтому буквы
// рисуются основным шрифтом, а рамка — «крылышками» как в игре.
const TAG_FONT = { file: path.join(FONT_DIR, 'symbols_skyquake.ttf'), family: 'WT Tag Borders' };
const BUNDLED_FALLBACK_FONTS = [
    { file: path.join(FONT_DIR, 'NotoSansCJK-Regular.ttc'), family: 'Noto Sans CJK SC', cjk: true },
    { file: path.join(FONT_DIR, 'NotoSerifTibetan-Regular.ttf'), family: 'Noto Serif Tibetan' },
    { file: path.join(FONT_DIR, 'NotoSansSymbols2-Regular.ttf'), family: 'Noto Sans Symbols 2' },
    { file: path.join(FONT_DIR, 'NotoSansMath-Regular.ttf'), family: 'Noto Sans Math' },
    { file: path.join(FONT_DIR, 'NotoSansJavanese-Regular.ttf'), family: 'Noto Sans Javanese' },
    { file: path.join(FONT_DIR, 'NotoSansThai-Regular.ttf'), family: 'Noto Sans Thai' },
    { file: path.join(FONT_DIR, 'NotoSansKhmer-Regular.ttf'), family: 'Noto Sans Khmer' },
    { file: path.join(FONT_DIR, 'NotoSansLao-Regular.ttf'), family: 'Noto Sans Lao' },
    { file: path.join(FONT_DIR, 'NotoSansDevanagari-Regular.ttf'), family: 'Noto Sans Devanagari' },
];

// Если встроенный CJK-шрифт почему-то не загрузился, пробуем системный.
const CJK_FONT_CANDIDATES = [
    { file: 'C:/Windows/Fonts/msyh.ttc', family: 'Microsoft YaHei' },
    { file: 'C:/Windows/Fonts/msyhbd.ttc', family: 'Microsoft YaHei' },
    { file: 'C:/Windows/Fonts/YuGothM.ttc', family: 'Yu Gothic' },
    { file: 'C:/Windows/Fonts/meiryo.ttc', family: 'Meiryo' },
    { file: 'C:/Windows/Fonts/simsun.ttc', family: 'SimSun' },
    { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { file: '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', family: 'Noto Sans CJK SC' },
    { file: '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { file: '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { file: '/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc', family: 'Noto Sans CJK SC' },
    { file: '/System/Library/Fonts/PingFang.ttc', family: 'PingFang SC' },
    { file: '/System/Library/Fonts/Supplemental/Songti.ttc', family: 'Songti SC' },
];

async function loadCanvas() {
    if (canvasLib !== null) return canvasLib || null;
    try {
        canvasLib = await import('@napi-rs/canvas');
        const { GlobalFonts } = canvasLib;
        let chosen = null;
        for (const font of FONT_CANDIDATES) {
            if (!fs.existsSync(font.regular)) continue;
            try {
                GlobalFonts.registerFromPath(font.regular, font.family);
                if (fs.existsSync(font.bold)) {
                    GlobalFonts.registerFromPath(font.bold, font.family);
                }
                fontFamily = font.family;
                chosen = font;
                break;
            } catch {
                // пробуем следующий шрифт
            }
        }

        if (chosen) {
            // Игровой шрифт рамок тегов (крылышки) — только для подписей полков.
            if (fs.existsSync(TAG_FONT.file)) {
                try {
                    GlobalFonts.registerFromPath(TAG_FONT.file, TAG_FONT.family);
                    tagFontFamily = TAG_FONT.family;
                } catch {
                    // без него теги отрисуются обычными символами
                }
            }

            // 1) Встроенные шрифты: CJK и распространённые «украшения» ников.
            let hasCjk = false;
            for (const font of BUNDLED_FALLBACK_FONTS) {
                if (!fs.existsSync(font.file)) continue;
                try {
                    GlobalFonts.registerFromPath(font.file, font.family);
                    if (!fallbackFontFamilies.includes(font.family)) fallbackFontFamilies.push(font.family);
                    if (font.cjk) hasCjk = true;
                } catch {
                    // битый или неподдерживаемый сборкой canvas файл — идём дальше
                }
            }

            // 2) Системный CJK — страховка, если встроенный не загрузился.
            if (!hasCjk) {
                for (const font of CJK_FONT_CANDIDATES) {
                    if (!fs.existsSync(font.file)) continue;
                    try {
                        GlobalFonts.registerFromPath(font.file, font.family);
                        if (!fallbackFontFamilies.includes(font.family)) fallbackFontFamilies.push(font.family);
                    } catch {
                        // .ttc может не поддерживаться конкретной сборкой canvas
                    }
                }
            }

            const systemFonts = FONT_CANDIDATES
                .filter(font => font !== FONT_CANDIDATES[0] && fs.existsSync(font.regular))
                .map(font => font.family);
            console.log(
                `🔤 Шрифт картинок: ${fontFamily} (${path.basename(chosen.regular)})` +
                ` • системные шрифты: ${systemFonts.length ? systemFonts.join(', ') : 'нет'}` +
                ` • fallback: ${fallbackFontFamilies.length ? fallbackFontFamilies.join(', ') : 'нет'}` +
                ` • теги полков: ${tagFontFamily || 'обычные символы'}`
            );
            if (!fallbackFontFamilies.length) {
                console.warn('⚠️ Шрифты для CJK/редких символов не найдены — часть ников может отображаться квадратиками');
            }
            // Страховка: если шрифт не подхватился, measureText вернёт 0 и PNG
            // останется без надписей — лучше сразу увидеть это в логах.
            try {
                const probe = canvasLib.createCanvas(10, 10).getContext('2d');
                probe.font = font(16);
                if (!probe.measureText('Тест').width) {
                    console.warn('⚠️ Шрифт зарегистрирован, но текст не измеряется — PNG может быть без надписей');
                }
            } catch {
                // диагностика не критична
            }
        } else {
            console.warn('⚠️ Шрифт для картинок не найден — текст на PNG не отрисуется');
        }
        return canvasLib;
    } catch (e) {
        console.warn('⚠️ @napi-rs/canvas недоступен, список будет текстом:', e.message);
        canvasLib = false;
        return null;
    }
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// Обрезает текст с «…», если он не влезает в maxWidth.
// Режем по code point, а не по UTF-16: иначе эмодзи и математические
// буквы (суррогатные пары) могут развалиться на половинки.
function fitText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    const chars = Array.from(text);
    while (chars.length > 1 && ctx.measureText(chars.join('') + '…').width > maxWidth) {
        chars.pop();
    }
    return chars.join('') + '…';
}

const fmt = (n) => Math.floor(Number(n) || 0).toLocaleString('ru-RU');

// Цвет ника по очкам игрока (/полк список):
//   0            — красный
//   1 … 1299     — жёлтый
//   1300 … 1499  — зелёный
//   1500+        — фиолетовый
function nickColor(points) {
    const p = Math.floor(Number(points) || 0);
    if (p <= 0) return '#ED4245';
    if (p < 1300) return '#FEE75C';
    if (p < 1500) return '#57F287';
    return '#B57BFF';
}

// Шрифт с текущим семейством (после loadCanvas) + fallback для иероглифов
function font(size, bold = false, leadingFamilies = []) {
    const families = [...leadingFamilies, fontFamily, ...fallbackFontFamilies]
        .filter(Boolean)
        .map(name => `"${name}"`)
        .join(', ');
    return `${bold ? 'bold ' : ''}${size}px ${families}, sans-serif`;
}

// Тег полка: сначала игровой шрифт рамок, затем обычный — если файла нет.
function tagFont(size, bold = false) {
    return font(size, bold, tagFontFamily ? [tagFontFamily] : []);
}

// Рамка тега — это отдельные символы-«крылышки» (box-drawing, стрелки,
// звёзды). В игре они чуть крупнее букв, поэтому рисуем обрамление
// отдельным размером: так тег выглядит как настоящий полковой, а не
// как набор случайных символов.
function splitClanTag(value) {
    const chars = Array.from(String(value || ''));
    const isWing = (char) => {
        const cp = char.codePointAt(0) || 0;
        return cp >= 0x2190 && cp <= 0x27BF;
    };
    let start = 0;
    while (start < chars.length && isWing(chars[start])) start += 1;
    let end = chars.length;
    while (end > start && isWing(chars[end - 1])) end -= 1;
    return {
        lead: chars.slice(0, start).join(''),
        core: chars.slice(start, end).join(''),
        tail: chars.slice(end).join(''),
        wings: start > 0 || end < chars.length,
    };
}

function measureClanTag(ctx, tag, size, bold, wingSize) {
    const parts = splitClanTag(tag);
    if (!parts.wings) {
        ctx.font = tagFont(size, bold);
        return ctx.measureText(tag).width;
    }
    ctx.font = tagFont(wingSize, bold);
    let width = ctx.measureText(parts.lead).width + ctx.measureText(parts.tail).width;
    ctx.font = tagFont(size, bold);
    width += ctx.measureText(parts.core).width;
    return width;
}

// Рисует тег с крылышками и возвращает занятую ширину.
function drawClanTag(ctx, tag, x, y, options = {}) {
    const size = Number(options.size) || 13;
    const bold = options.bold !== false;
    const color = options.color || '#ffffff';
    const maxWidth = Number.isFinite(options.maxWidth) ? options.maxWidth : Infinity;
    const wingSize = Math.round(size * (Number(options.wingScale) || 1.28) * 2) / 2;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    // Без игрового шрифта «крылышки» выглядели бы как увеличенные
    // символы рамки — в этом случае рисуем тег ровно, как раньше.
    const parts = tagFontFamily
        ? splitClanTag(tag)
        : { lead: '', core: String(tag || ''), tail: '', wings: false };
    if (!parts.wings || measureClanTag(ctx, tag, size, bold, wingSize) > maxWidth) {
        // Обычный тег или слишком длинный: ровный шрифт + обрезка.
        ctx.font = tagFont(size, bold);
        ctx.fillStyle = color;
        const visible = fitText(ctx, tag, maxWidth);
        ctx.fillText(visible, x, y);
        return ctx.measureText(visible).width;
    }

    let cursor = x;
    const draw = (text, fontSize) => {
        if (!text) return;
        ctx.font = tagFont(fontSize, bold);
        ctx.fillStyle = color;
        ctx.fillText(text, cursor, y);
        cursor += ctx.measureText(text).width;
    };

    draw(parts.lead, wingSize);
    if (parts.lead) cursor += 1.5;
    draw(parts.core, size);
    if (parts.tail) cursor += 1.5;
    draw(parts.tail, wingSize);
    return cursor - x;
}

// Общие помощники для других рендереров (например, replay-image.js)
export { loadCanvas, roundRect, fitText, font, tagFont };

/**
 * Рисует PNG со списком игроков полка.
 * Возвращает Buffer или null, если canvas недоступен.
 */
export async function renderRegimentListImage({ tagName, place, totalPoints, membersCount, members }) {
    const lib = await loadCanvas();
    if (!lib) return null;
    const { createCanvas } = lib;

    const PT = (size, bold) => font(size, bold);

    // ---- размеры ----
    const PAD = 40;
    const COL_W = 620;
    const COL_GAP = 28;
    const ROW_H = 32;
    const COLUMNS = members.length > 40 ? 2 : 1;
    const rowsPerCol = Math.ceil(members.length / COLUMNS);
    const width = PAD * 2 + COL_W * COLUMNS + COL_GAP * (COLUMNS - 1);

    // ---- высота считается по шапке ----
    const HEADER_TOP = PAD + 10;          // верх акцентной полосы
    const TITLE_Y = HEADER_TOP + 24;
    const STATS_Y = TITLE_Y + 52;
    const DIVIDER_Y = STATS_Y + 44;
    const COLHEAD_Y = DIVIDER_Y + 18;
    const TABLE_Y = COLHEAD_Y + 34;
    const FOOTER_GAP = 30;
    const height = TABLE_Y + rowsPerCol * ROW_H + PAD + FOOTER_GAP;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    // ---- фон ----
    ctx.fillStyle = '#1e1f22';
    ctx.fillRect(0, 0, width, height);

    // акцентная полоса сверху
    ctx.fillStyle = '#57F287';
    roundRect(ctx, PAD, HEADER_TOP, width - PAD * 2, 6, 3);
    ctx.fill();

    // ---- заголовок ----
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    const title = 'Полк: ' + tagName;
    let titleSize = 36;
    ctx.font = PT(titleSize, true);
    while (titleSize > 20 && ctx.measureText(title).width > width - PAD * 2) {
        titleSize -= 2;
        ctx.font = PT(titleSize, true);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, PAD, TITLE_Y);

    // ---- строка со статистикой ----
    const stats = [
        'Место: ' + (place ? fmt(place) : '—'),
        'Полковые очки: ' + fmt(totalPoints),
        'Кол-во: ' + fmt(membersCount) + ' человек',
    ].join('   •   ');
    ctx.font = PT(21, false);
    ctx.fillStyle = '#b5bac1';
    ctx.fillText(stats, PAD, STATS_Y);

    // разделитель
    ctx.fillStyle = '#3f4147';
    ctx.fillRect(PAD, DIVIDER_Y, width - PAD * 2, 2);

    // ---- шапка колонок ----
    ctx.font = PT(17, true);
    ctx.fillStyle = '#949ba4';
    ctx.textBaseline = 'middle';

    for (let c = 0; c < COLUMNS; c += 1) {
        const x = PAD + c * (COL_W + COL_GAP);
        ctx.textAlign = 'left';
        ctx.fillText('№', x + 10, COLHEAD_Y + 12);
        ctx.fillText('Игрок', x + 72, COLHEAD_Y + 12);
        ctx.textAlign = 'right';
        ctx.fillText('Очки', x + COL_W - 8, COLHEAD_Y + 12);
    }

    // ---- строки игроков ----
    const rankW = 46;
    const pointsW = 130;
    const nickXOffset = rankW + 26;
    const nickMaxW = COL_W - nickXOffset - pointsW;

    members.forEach((member, index) => {
        const col = Math.floor(index / rowsPerCol);
        const row = index % rowsPerCol;
        const x = PAD + col * (COL_W + COL_GAP);
        const y = TABLE_Y + row * ROW_H;
        const centerY = y + ROW_H / 2;

        // фон через строку
        if (index % 2 === 0) {
            ctx.fillStyle = '#26282c';
            roundRect(ctx, x - 8, y - 1, COL_W + 16, ROW_H - 4, 6);
            ctx.fill();
        }

        // номер
        ctx.font = PT(19, false);
        ctx.fillStyle = '#949ba4';
        ctx.textAlign = 'right';
        ctx.fillText(String(index + 1), x + rankW, centerY);

        // ник (цвет зависит от очков)
        ctx.font = PT(20, false);
        ctx.fillStyle = nickColor(member.points);
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, member.name || '?', nickMaxW), x + nickXOffset, centerY);

        // очки (тем же цветом, что и ник)
        ctx.font = PT(20, true);
        ctx.fillStyle = nickColor(member.points);
        ctx.textAlign = 'right';
        ctx.fillText(fmt(member.points || 0), x + COL_W - 8, centerY);
    });

    // ---- футер ----
    ctx.font = PT(17, false);
    ctx.fillStyle = '#6d6f78';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Источник: BeKuT SaN', width - PAD, height - 18);

    return canvas.toBuffer('image/png');
}

// ---- маленькие иконки для карточки боя (как на сайте реплеев) ----
function drawRosterIcon(ctx, kind, cx, cy, size, color) {
    const s = Number(size) || 16;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1, s * 0.09);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (kind === 'kill') {
        // прицел
        const r = s * 0.34;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
        const tick = s * 0.16;
        ctx.beginPath();
        ctx.moveTo(cx - r - tick, cy); ctx.lineTo(cx - r + 1, cy);
        ctx.moveTo(cx + r - 1, cy); ctx.lineTo(cx + r + tick, cy);
        ctx.moveTo(cx, cy - r - tick); ctx.lineTo(cx, cy - r + 1);
        ctx.moveTo(cx, cy + r - 1); ctx.lineTo(cx, cy + r + tick);
        ctx.stroke();
    } else if (kind === 'skull') {
        // череп: купол + челюсть + глаза
        const r = s * 0.32;
        ctx.beginPath();
        ctx.arc(cx, cy - s * 0.08, r, Math.PI, 0);
        ctx.lineTo(cx + r, cy + s * 0.16);
        ctx.lineTo(cx - r, cy + s * 0.16);
        ctx.closePath();
        ctx.fill();
        roundRect(ctx, cx - s * 0.19, cy + s * 0.24, s * 0.38, s * 0.17, s * 0.05);
        ctx.fill();
        ctx.fillStyle = '#111216';
        ctx.beginPath(); ctx.arc(cx - r * 0.42, cy - s * 0.08, r * 0.23, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(cx + r * 0.42, cy - s * 0.08, r * 0.23, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx, cy + s * 0.08);
        ctx.lineTo(cx - s * 0.06, cy + s * 0.19);
        ctx.lineTo(cx + s * 0.06, cy + s * 0.19);
        ctx.closePath();
        ctx.fill();
    } else if (kind === 'assist') {
        // палец вверх: кулак + большой палец (читается и в 16 px)
        ctx.save();
        ctx.translate(cx - s * 0.17, cy - s * 0.02);
        ctx.rotate(-0.24);
        roundRect(ctx, -s * 0.105, -s * 0.40, s * 0.21, s * 0.44, s * 0.10);
        ctx.fill();
        ctx.restore();
        roundRect(ctx, cx - s * 0.23, cy - s * 0.05, s * 0.50, s * 0.40, s * 0.10);
        ctx.fill();
    } else if (kind === 'flag') {
        // флаг
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.28, cy - s * 0.36);
        ctx.lineTo(cx - s * 0.28, cy + s * 0.38);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.28, cy - s * 0.34);
        ctx.lineTo(cx + s * 0.34, cy - s * 0.17);
        ctx.lineTo(cx - s * 0.28, cy - s * 0.01);
        ctx.closePath();
        ctx.fill();
    } else if (kind === 'score') {
        // мишень
        ctx.beginPath(); ctx.arc(cx, cy, s * 0.34, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, s * 0.16, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(cx, cy, s * 0.045, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
}

const ROSTER_STATS = [
    { key: 'kills', label: 'килы', icon: 'kill' },
    { key: 'deaths', label: 'смерти', icon: 'skull' },
    { key: 'assists', label: 'ассист', icon: 'assist' },
    { key: 'captures', label: 'захват', icon: 'flag' },
    { key: 'score', label: 'очки', icon: 'score' },
];

function rosterNumber(value) {
    return Math.max(0, Math.floor(Number(value) || 0));
}

// BR игрока: диапазон по всему сетапу (например 6.3–10.3), как на карточке боя.
function rosterBRText(player, brs) {
    if (!brs || typeof brs.get !== 'function') return '—';
    const values = [];
    for (const unit of player?.units || []) {
        const value = brs.get(unit.unitId) ?? brs.get(unit.name);
        const br = Number(value);
        if (Number.isFinite(br) && br > 0) values.push(br);
    }
    if (!values.length) return '—';
    const min = Math.min(...values);
    const max = Math.max(...values);
    const text = value => (Math.round(value * 10) / 10).toFixed(1);
    return min === max ? text(max) : text(min) + '–' + text(max);
}

/**
 * Сетап под ником в карточке боя: машина первого спавна идёт первой и
 * подсвечивается зелёным, остальные разделяются « | » как в игре.
 * player.units может быть массивом строк (старые кэши) или объектов.
 */
function drawReplayLineup(ctx, player, x, y, maxWidth) {
    const norm = value => String(value || '').trim().toLowerCase()
        .replace(/^(?:tankmodels|ships|aircraft|structures)\//, '');
    const source = Array.isArray(player?.units) && player.units.length
        ? player.units
        : (player?.vehicle && player.vehicle !== '—'
            ? [{ name: player.vehicle, unitId: player.unitId }]
            : []);
    const units = source
        .map(unit => (typeof unit === 'string'
            ? { name: unit.trim(), unitId: '', firstSpawn: false, used: true }
            : {
                name: String(unit?.name || unit?.unitName || unit?.vehicle || '').trim(),
                unitId: String(unit?.unitId || unit?.id || ''),
                firstSpawn: unit?.firstSpawn === true,
                used: unit?.used !== false,
            }))
        .filter(unit => unit.name && unit.name !== '—');
    if (!units.length) return;

    // Машина первого спавна: явный флаг, затем unitId, затем название.
    let firstIndex = units.findIndex(unit => unit.firstSpawn);
    if (firstIndex < 0 && player?.unitId) {
        const unitId = norm(player.unitId);
        firstIndex = units.findIndex(unit => norm(unit.unitId) === unitId);
    }
    if (firstIndex < 0 && player?.vehicle) {
        const vehicle = norm(player.vehicle);
        firstIndex = units.findIndex(unit => norm(unit.name) === vehicle);
    }
    // Гарантия зелёной отметки: даже если техника первого спавна не
    // сопоставилась (старый кэш/битый unitId), подсвечиваем первую машину.
    if (firstIndex < 0) {
        firstIndex = units.findIndex(unit => unit.used);
        if (firstIndex < 0) firstIndex = 0;
    }
    if (firstIndex > 0) {
        const [first] = units.splice(firstIndex, 1);
        units.unshift(first);
    }
    const segments = units.map((unit, index) => ({
        text: unit.name,
        first: index === 0,
    }));

    const sep = ' | ';
    const measure = (size) => {
        ctx.font = font(size);
        let width = 0;
        segments.forEach((segment, index) => {
            if (index) width += ctx.measureText(sep).width;
            width += ctx.measureText(segment.text).width;
        });
        return width;
    };

    // Обычно сетап из 3–6 машин влезает в 13 px. Если нет — аккуратно
    // уменьшаем шрифт, а совсем длинный сетап обрезаем с многоточием.
    let size = 13;
    while (size > 10 && measure(size) > maxWidth) size -= 0.5;
    if (measure(size) > maxWidth) {
        ctx.font = font(10);
        ctx.fillStyle = '#9298a2';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(fitText(ctx, segments.map(segment => segment.text).join(sep), maxWidth), x, y);
        return;
    }

    ctx.font = font(size);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    let cursor = x;
    segments.forEach((segment, index) => {
        if (index) {
            ctx.fillStyle = '#5b5f68';
            ctx.fillText(sep, cursor, y);
            cursor += ctx.measureText(sep).width;
        }
        ctx.fillStyle = segment.first ? '#57F287' : '#9298a2';
        ctx.fillText(segment.text, cursor, y);
        cursor += ctx.measureText(segment.text).width;
    });
}

/**
 * Карточка боя в стиле сайта реплеев War Thunder: две команды рядом,
 * статистика по игрокам и полный сетап техники под ником.
 * teams: [{ tag, win, verdict, players: [{ nick, clanTag, kills, deaths, assists, captures, score, units }] }]
 * brs: Map<unitId, BR> (необязательно)
 */
async function renderBattleRosterImage(lib, { title, timeText, mapText, teams, brs }) {
    const { createCanvas } = lib;

    const WIDTH = 1600;
    const PAD = 24;
    const GAP = 16;
    const PANEL_W = Math.floor((WIDTH - PAD * 2 - GAP) / 2);
    const HEADER_H = 56;
    const COLHDR_H = 44;
    const ROW_H = 64;
    const TOTAL_H = 42;
    const BOTTOM_PAD = 8;
    const TITLE_H = 42;
    const PANEL_Y = PAD + TITLE_H;
    const rows = Math.max(1, ...teams.map(team => (team.players || []).length));
    const PANEL_H = HEADER_H + COLHDR_H + rows * ROW_H + TOTAL_H + BOTTOM_PAD;
    const HEIGHT = PANEL_Y + PANEL_H + 30;

    // центры колонок статистики (справа налево). БР выравниваем по правому
    // краю панели: диапазон «10.0–11.0» шире остальных значений и иначе
    // упирается в рамку.
    const BR_RIGHT = PANEL_W - 16;
    const SCORE_CENTER = BR_RIGHT - 112;
    const CAP_CENTER = SCORE_CENTER - 56;
    const ASSIST_CENTER = CAP_CENTER - 56;
    const DEATH_CENTER = ASSIST_CENTER - 56;
    const KILL_CENTER = DEATH_CENTER - 56;
    const STAT_CENTERS = {
        kills: KILL_CENTER,
        deaths: DEATH_CENTER,
        assists: ASSIST_CENTER,
        captures: CAP_CENTER,
        score: SCORE_CENTER,
    };
    const NAME_X = 52;

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');

    // фон
    ctx.fillStyle = '#0d0e11';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // ---- заголовок карточки ----
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#57F287';
    roundRect(ctx, PAD, PAD + 2, 4, 20, 2);
    ctx.fill();

    const titleText = String(title || 'СОСТАВ').toUpperCase();
    ctx.font = font(20, true);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(titleText, PAD + 14, PAD + 12);
    const titleW = ctx.measureText(titleText).width;

    const metaText = [mapText, timeText].filter(Boolean).join('   ·   ');
    const metaX = PAD + 14 + titleW + 16;
    const metaMaxW = WIDTH - PAD - metaX;
    ctx.font = font(15, false);
    ctx.fillStyle = '#8b909a';
    if (metaText) ctx.fillText(fitText(ctx, metaText, metaMaxW), metaX, PAD + 12);

    // ---- две панели команд ----
    teams.slice(0, 2).forEach((team, side) => {
        const x = PAD + side * (PANEL_W + GAP);
        const y = PANEL_Y;
        const players = Array.isArray(team.players) ? team.players : [];
        const accent = team.win ? '#57F287' : (team.verdict === 'НИЧЬЯ' ? '#FEE75C' : '#ED4245');

        // панель
        ctx.fillStyle = '#111216';
        roundRect(ctx, x, y, PANEL_W, PANEL_H, 10);
        ctx.fill();
        ctx.strokeStyle = '#26282e';
        ctx.lineWidth = 1;
        roundRect(ctx, x + 0.5, y + 0.5, PANEL_W - 1, PANEL_H - 1, 10);
        ctx.stroke();

        // шапка: team N · игроков, тег полка, вердикт
        ctx.fillStyle = accent;
        roundRect(ctx, x + 18, y + 17, 4, 22, 2);
        ctx.fill();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = font(14, false);
        ctx.fillStyle = '#8b909a';
        const teamLabel = 'team ' + (side + 1);
        ctx.fillText(teamLabel, x + 30, y + 29);
        const teamLabelW = ctx.measureText(teamLabel).width;

        ctx.fillStyle = '#5f636b';
        ctx.fillText('· ' + players.length, x + 30 + teamLabelW + 6, y + 29);
        const countW = ctx.measureText('· ' + players.length).width;

        const tagX = x + 30 + teamLabelW + 6 + countW + 12;
        drawClanTag(ctx, team.tag || '—', tagX, y + 29, {
            size: 20,
            bold: true,
            maxWidth: x + PANEL_W - 150 - tagX,
            color: '#ffffff',
            wingScale: 1.25,
        });

        ctx.textAlign = 'right';
        ctx.font = font(13, true);
        ctx.fillStyle = accent;
        ctx.fillText(team.verdict || '', x + PANEL_W - 18, y + 29);

        // разделитель под шапкой
        ctx.fillStyle = '#22242a';
        ctx.fillRect(x + 1, y + HEADER_H - 1, PANEL_W - 2, 1);

        // заголовки колонок
        const colTop = y + HEADER_H;
        ctx.textAlign = 'center';
        for (const stat of ROSTER_STATS) {
            const cx = x + STAT_CENTERS[stat.key];
            drawRosterIcon(ctx, stat.icon, cx, colTop + 15, 16, '#8b909a');
            ctx.font = font(9.5, false);
            ctx.fillStyle = '#6d7078';
            ctx.fillText(stat.label, cx, colTop + 33);
        }
        ctx.textAlign = 'right';
        ctx.font = font(10, true);
        ctx.fillStyle = '#6d7078';
        ctx.fillText('БР', x + BR_RIGHT, colTop + 21);

        ctx.fillStyle = '#1d1f24';
        ctx.fillRect(x + 12, colTop + COLHDR_H - 1, PANEL_W - 24, 1);

        // строки игроков
        const rowStart = colTop + COLHDR_H;
        for (let i = 0; i < rows; i++) {
            const ry = rowStart + i * ROW_H;
            const player = players[i];
            if (!player) continue;

            if (i % 2 === 0) {
                ctx.fillStyle = '#17181d';
                roundRect(ctx, x + 10, ry + 2, PANEL_W - 20, ROW_H - 6, 6);
                ctx.fill();
            }

            // номер игрока в маленькой рамке (жёлтый, как на карточке реплея)
            const badgeS = 20;
            const badgeX = x + 18;
            const badgeY = ry + 13;
            const badgeColor = '#E8B84B';
            ctx.strokeStyle = badgeColor;
            ctx.lineWidth = 1.2;
            roundRect(ctx, badgeX + 0.5, badgeY + 0.5, badgeS - 1, badgeS - 1, 4);
            ctx.stroke();
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.font = font(11, true);
            ctx.fillStyle = badgeColor;
            ctx.fillText(String(i + 1), badgeX + badgeS / 2, badgeY + badgeS / 2 + 0.5);

            // ник + тег полка
            const statY = ry + 23;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            let nameX = x + NAME_X;
            if (player.clanTag) {
                const tagW = drawClanTag(ctx, player.clanTag, nameX, statY, {
                    size: 13,
                    bold: true,
                    maxWidth: 112,
                    color: '#c7cbd1',
                    wingScale: 1.3,
                });
                nameX += tagW + 9;
            }
            ctx.font = font(18, false);
            ctx.fillStyle = '#ffffff';
            const nickMaxW = (x + KILL_CENTER - 36) - nameX;
            ctx.fillText(fitText(ctx, player.nick || '?', Math.max(30, nickMaxW)), nameX, statY);

            // сетап техники из этого боя — второй строкой под ником:
            // первая машина (первый спавн) зелёная, остальные через « | »
            drawReplayLineup(ctx, player, x + NAME_X, ry + 46, PANEL_W - NAME_X - 18);

            // статистика
            for (const stat of ROSTER_STATS) {
                const cx = x + STAT_CENTERS[stat.key];
                const value = rosterNumber(player[stat.key]);
                let color = '#e3e5e8';
                if (stat.key === 'kills') color = value > 0 ? '#57F287' : '#5f636b';
                else if (stat.key === 'deaths') color = value > 0 ? '#ED4245' : '#5f636b';
                else if (value === 0) color = '#5f636b';
                else if (stat.key === 'score') color = '#ffffff';

                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.font = font(17, stat.key === 'score');
                ctx.fillStyle = color;
                ctx.fillText(fmt(value), cx, statY);
            }

            // BR сетапа (диапазон) — по правому краю, чтобы не резать длинные
            // значения вроде «10.0–11.0»
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            ctx.font = font(14, true);
            ctx.fillStyle = '#b5bac1';
            ctx.fillText(rosterBRText(player, brs), x + BR_RIGHT, statY);
        }

        // итоги
        const totalY = y + PANEL_H - TOTAL_H;
        ctx.fillStyle = '#1d1f24';
        ctx.fillRect(x + 12, totalY, PANEL_W - 24, 1);
        const totalMid = totalY + TOTAL_H / 2;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = font(13, true);
        ctx.fillStyle = '#8b909a';
        ctx.fillText('итого', x + NAME_X, totalMid);

        ctx.textAlign = 'center';
        for (const stat of ROSTER_STATS) {
            const cx = x + STAT_CENTERS[stat.key];
            const total = players.reduce((sum, player) => sum + rosterNumber(player[stat.key]), 0);
            ctx.font = font(15, true);
            ctx.fillStyle = total > 0 ? (stat.key === 'score' ? '#ffffff' : '#e3e5e8') : '#5f636b';
            ctx.fillText(fmt(total), cx, totalMid);
        }
    });

    // футер
    ctx.textBaseline = 'bottom';
    ctx.font = font(12, false);
    ctx.fillStyle = '#565a63';
    ctx.textAlign = 'left';
    ctx.fillText('War Thunder · Полковые бои', PAD, HEIGHT - 10);
    ctx.textAlign = 'right';
    ctx.fillText('Источник: BeKuT SaN', WIDTH - PAD, HEIGHT - 10);

    return canvas.toBuffer('image/png');
}

/**
 * Рисует PNG с составом полка (/пб полк, /полк поиск).
 * Если переданы две команды (teams) — рисует карточку боя как на сайте
 * реплеев: две панели, статистика и полный сетап под ником.
 * Иначе — простой список players: [{ nick, vehicle, points }].
 */
export async function renderCompositionImage({ title, timeText, mapText, players, teams, brs }) {
    const lib = await loadCanvas();
    if (!lib) return null;
    if (Array.isArray(teams) && teams.length >= 2) {
        return renderBattleRosterImage(lib, { title, timeText, mapText, teams, brs });
    }
    return renderSimpleCompositionImage(lib, { title, timeText, mapText, players });
}

async function renderSimpleCompositionImage(lib, { title, timeText, mapText, players }) {
    const { createCanvas } = lib;

    const PAD = 32;
    const WIDTH = 820;
    const ROW_H = 30;
    const rows = Math.max(1, players.length);

    const TITLE_Y = PAD;
    const META1_Y = TITLE_Y + 42;
    const META2_Y = META1_Y + 26;
    const DIVIDER_Y = META2_Y + 32;
    const HEAD_Y = DIVIDER_Y + 14;
    const TABLE_Y = HEAD_Y + 30;
    const HEIGHT = TABLE_Y + rows * ROW_H + 40;

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');

    // фон
    ctx.fillStyle = '#1e1f22';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // зелёная полоска слева от заголовка
    ctx.fillStyle = '#57F287';
    roundRect(ctx, PAD, TITLE_Y + 2, 6, 32, 3);
    ctx.fill();

    // заголовок
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = font(28, true);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, PAD + 18, TITLE_Y);

    // время и карта
    ctx.font = font(17, false);
    ctx.fillStyle = '#949ba4';
    ctx.fillText(timeText, PAD + 18, META1_Y);

    ctx.font = font(19, false);
    ctx.fillStyle = '#dbdee1';
    ctx.fillText(mapText, PAD + 18, META2_Y);

    ctx.fillStyle = '#3f4147';
    ctx.fillRect(PAD, DIVIDER_Y, WIDTH - PAD * 2, 2);

    // колонки
    const nickX = PAD + 12;
    const nickW = 250;
    const vehX = nickX + nickW + 10;
    const pointsRight = WIDTH - PAD - 10;
    const vehW = pointsRight - 110 - vehX;

    // шапка таблицы
    ctx.textBaseline = 'middle';
    ctx.font = font(15, true);
    ctx.fillStyle = '#949ba4';
    ctx.textAlign = 'left';
    ctx.fillText('Игрок', nickX, HEAD_Y + 10);
    ctx.fillText('Техника', vehX, HEAD_Y + 10);
    ctx.textAlign = 'right';
    ctx.fillText('Очки', pointsRight, HEAD_Y + 10);

    // строки
    players.forEach((player, i) => {
        const y = TABLE_Y + i * ROW_H;
        const cy = y + ROW_H / 2;

        if (i % 2 === 0) {
            ctx.fillStyle = '#26282c';
            roundRect(ctx, PAD, y, WIDTH - PAD * 2, ROW_H - 3, 6);
            ctx.fill();
        }

        ctx.font = font(18, false);
        ctx.fillStyle = '#dbdee1';
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, player.nick || '?', nickW), nickX, cy);

        ctx.font = font(17, false);
        ctx.fillStyle = '#b5bac1';
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, player.vehicle || '—', vehW), vehX, cy);

        ctx.font = font(18, true);
        ctx.fillStyle = '#57F287';
        ctx.textAlign = 'right';
        const points = player.points === null || player.points === undefined ? '—' : fmt(player.points);
        ctx.fillText(points, pointsRight, cy);
    });

    // футер
    ctx.font = font(15, false);
    ctx.fillStyle = '#6d6f78';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Источник: BeKuT SaN', WIDTH - PAD, HEIGHT - 10);

    return canvas.toBuffer('image/png');
}

/**
 * Рисует PNG-карточку статистики полка за день (/стат полк):
 *   Полк <tag> получил N очков.
 *   Сыграно боёв: M   •   место: N   •   Рейтинг: N
 *   Игрок | Очки | Изменение
 * players: [{ nick, points, change, battles }]
 */
export async function renderRegimentStatImage({ tagName, clanDelta, battles, place, rating, players, session }) {
    const lib = await loadCanvas();
    if (!lib) return null;
    const { createCanvas } = lib;

    const PAD = 36;
    const WIDTH = 900;
    const ROW_H = 32;
    const rows = Math.max(1, players.length);

    const HEADER_TOP = PAD + 8;
    const TITLE_Y = HEADER_TOP + 24;
    const SUB_Y = TITLE_Y + 50;
    const SESSION_Y = SUB_Y + 34;
    const SESSION2_Y = SESSION_Y + 26;
    const DIVIDER_Y = SESSION2_Y + 34;
    const COLHEAD_Y = DIVIDER_Y + 16;
    const TABLE_Y = COLHEAD_Y + 36;
    const FOOTER_GAP = 26;
    const HEIGHT = TABLE_Y + rows * ROW_H + PAD + FOOTER_GAP;

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');

    // ---- фон ----
    ctx.fillStyle = '#1e1f22';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // акцентная полоса сверху
    ctx.fillStyle = '#57F287';
    roundRect(ctx, PAD, HEADER_TOP, WIDTH - PAD * 2, 6, 3);
    ctx.fill();

    // ---- заголовок ----
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    const title = 'Полк ' + (tagName || '—') + ' получил ' + fmt(clanDelta) + ' очков.';
    let titleSize = 32;
    ctx.font = font(titleSize, true);
    while (titleSize > 20 && ctx.measureText(title).width > WIDTH - PAD * 2) {
        titleSize -= 2;
        ctx.font = font(titleSize, true);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, PAD, TITLE_Y);

    // ---- строка со статистикой ----
    const statsLine = [
        'Сыграно боёв: ' + fmt(battles),
        'место: ' + (place ? fmt(place) : '—'),
        'Рейтинг: ' + fmt(rating),
    ].join('   •   ');
    ctx.font = font(20, false);
    ctx.fillStyle = '#b5bac1';
    ctx.fillText(statsLine, PAD, SUB_Y);

    // ---- винрейт сессии полковых боёв ----
    if (session) {
        const hasWinrate = session.winrate !== null && session.winrate !== undefined;

        // строка 1: винрейт сессии
        const prefix = 'Винрейт сессии (' + session.label + '): ';
        ctx.font = font(20, false);
        ctx.fillStyle = '#b5bac1';
        ctx.fillText(prefix, PAD, SESSION_Y);
        const prefixWidth = ctx.measureText(prefix).width;
        ctx.font = font(20, true);
        ctx.fillStyle = hasWinrate ? (session.winrate >= 50 ? '#57F287' : '#ED4245') : '#949ba4';
        ctx.fillText(hasWinrate ? session.winrate + '%' : '—', PAD + prefixWidth, SESSION_Y);

        // строка 2: W/L и количество боёв в сессии
        const wlText = 'W/L: ' + session.wins + ' / ' + session.losses;
        const battlesText = 'Боёв в сессии: ' + session.battles +
            (session.draws ? ' (ничьих: ' + session.draws + ')' : '');
        ctx.font = font(20, false);
        ctx.fillStyle = '#b5bac1';
        ctx.fillText(wlText, PAD, SESSION2_Y);
        const wlWidth = ctx.measureText(wlText).width;
        ctx.fillText('   •   ' + battlesText, PAD + wlWidth, SESSION2_Y);
    }

    // разделитель
    ctx.fillStyle = '#3f4147';
    ctx.fillRect(PAD, DIVIDER_Y, WIDTH - PAD * 2, 2);

    // ---- шапка таблицы ----
    const nickX = PAD + 12;
    const pointsRight = PAD + 560;
    const changeRight = WIDTH - PAD - 12;
    const nickW = pointsRight - 150 - nickX;

    ctx.textBaseline = 'middle';
    ctx.font = font(16, true);
    ctx.fillStyle = '#949ba4';
    ctx.textAlign = 'left';
    ctx.fillText('Игрок', nickX, COLHEAD_Y + 12);
    ctx.textAlign = 'right';
    ctx.fillText('Очки', pointsRight, COLHEAD_Y + 12);
    ctx.fillText('Изменение', changeRight, COLHEAD_Y + 12);

    // ---- строки игроков ----
    players.forEach((player, i) => {
        const y = TABLE_Y + i * ROW_H;
        const cy = y + ROW_H / 2;

        if (i % 2 === 0) {
            ctx.fillStyle = '#26282c';
            roundRect(ctx, PAD, y, WIDTH - PAD * 2, ROW_H - 3, 6);
            ctx.fill();
        }

        ctx.font = font(19, false);
        ctx.fillStyle = nickColor(player.points);
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, player.nick || '?', nickW), nickX, cy);

        ctx.font = font(19, true);
        ctx.fillStyle = nickColor(player.points);
        ctx.textAlign = 'right';
        ctx.fillText(fmt(player.points || 0), pointsRight, cy);

        const change = Math.round(Number(player.change) || 0);
        ctx.fillStyle = change > 0 ? '#57F287' : change < 0 ? '#ED4245' : '#949ba4';
        ctx.fillText(change > 0 ? '+' + fmt(change) : fmt(change), changeRight, cy);
    });

    // ---- футер ----
    ctx.font = font(16, false);
    ctx.fillStyle = '#6d6f78';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Источник: BeKuT SaN', WIDTH - PAD, HEIGHT - 16);

    return canvas.toBuffer('image/png');
}

/**
 * Рисует PNG-карточку статистики игроков полка за сессию ПБ (/статист полк):
 *   <tag> — статистика за сессию
 *   Сессия ещё идёт. (17:00–01:00 МСК)
 *   Игрок | К/Д (килы/смерти) | К/Б (килы/бои) | Поднял за сессию
 * players: [{ nick, kills, deaths, battles, kd, kb, change }]
 */
export async function renderRegimentSessionStatsImage({ tagName, session, totals, players }) {
    const lib = await loadCanvas();
    if (!lib) return null;
    const { createCanvas } = lib;

    const PAD = 36;
    const WIDTH = 1100;
    const ROW_H = 32;
    const rows = Math.max(1, players.length);

    const HEADER_TOP = PAD + 8;
    const TITLE_Y = HEADER_TOP + 24;
    const SUB_Y = TITLE_Y + 46;
    const DIVIDER_Y = SUB_Y + 34;
    const COLHEAD_Y = DIVIDER_Y + 16;
    const TABLE_Y = COLHEAD_Y + 36;
    // Итог рисуем выше футера, отдельной жирной белой строкой
    const TOTALS_Y = TABLE_Y + rows * ROW_H + 30;
    const HEIGHT = TOTALS_Y + 34 + PAD;

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');

    // ---- фон ----
    ctx.fillStyle = '#1e1f22';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // акцентная полоса сверху
    ctx.fillStyle = '#57F287';
    roundRect(ctx, PAD, HEADER_TOP, WIDTH - PAD * 2, 6, 3);
    ctx.fill();

    // ---- заголовок ----
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    const title = (tagName || '—') + ' — статистика за сессию';
    let titleSize = 32;
    ctx.font = font(titleSize, true);
    while (titleSize > 20 && ctx.measureText(title).width > WIDTH - PAD * 2) {
        titleSize -= 2;
        ctx.font = font(titleSize, true);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(title, PAD, TITLE_Y);

    // ---- статус сессии ----
    const active = Boolean(session && session.active);
    const status = active ? 'Сессия ещё идёт.' : 'Сессия завершена.';
    const label = session ? ' (' + session.label + ')' : '';
    ctx.font = font(20, false);
    ctx.fillStyle = active ? '#57F287' : '#b5bac1';
    ctx.fillText(status + label, PAD, SUB_Y);

    // разделитель
    ctx.fillStyle = '#3f4147';
    ctx.fillRect(PAD, DIVIDER_Y, WIDTH - PAD * 2, 2);

    // ---- шапка таблицы ----
    const nickX = PAD + 12;
    const kdRight = PAD + 620;
    const kbRight = PAD + 810;
    const changeRight = WIDTH - PAD - 12;
    const nickW = kdRight - 190 - nickX;

    ctx.textBaseline = 'middle';
    ctx.font = font(16, true);
    ctx.fillStyle = '#949ba4';
    ctx.textAlign = 'left';
    ctx.fillText('Игрок', nickX, COLHEAD_Y + 12);
    ctx.textAlign = 'right';
    ctx.fillText('К/Д (килы/смерти)', kdRight, COLHEAD_Y + 12);
    ctx.fillText('К/Б (килы/бои)', kbRight, COLHEAD_Y + 12);
    ctx.fillText('Поднял за сессию', changeRight, COLHEAD_Y + 12);

    // ---- строки игроков ----
    const ratio = (value) => {
        const n = Number(value);
        if (!Number.isFinite(n)) return '—';
        return n.toFixed(2);
    };

    players.forEach((player, i) => {
        const y = TABLE_Y + i * ROW_H;
        const cy = y + ROW_H / 2;

        if (i % 2 === 0) {
            ctx.fillStyle = '#26282c';
            roundRect(ctx, PAD, y, WIDTH - PAD * 2, ROW_H - 3, 6);
            ctx.fill();
        }

        ctx.font = font(19, false);
        ctx.fillStyle = '#dbdee1';
        ctx.textAlign = 'left';
        ctx.fillText(fitText(ctx, player.nick || '?', nickW), nickX, cy);

        // К/Д: значение + (килы/смерти)
        ctx.textAlign = 'right';
        ctx.font = font(19, true);
        ctx.fillStyle = player.kd >= 1 ? '#57F287' : '#ED4245';
        const kdText = ratio(player.kd);
        ctx.fillText(kdText, kdRight - 100, cy);
        ctx.font = font(17, false);
        ctx.fillStyle = '#949ba4';
        ctx.fillText('(' + fmt(player.kills) + '/' + fmt(player.deaths) + ')', kdRight, cy);

        // К/Б: значение + (килы/бои)
        ctx.font = font(19, true);
        ctx.fillStyle = player.kb >= 1 ? '#57F287' : '#ED4245';
        const kbText = ratio(player.kb);
        ctx.fillText(kbText, kbRight - 100, cy);
        ctx.font = font(17, false);
        ctx.fillStyle = '#949ba4';
        ctx.fillText('(' + fmt(player.kills) + '/' + fmt(player.battles) + ')', kbRight, cy);

        // Рейтинг за сессию: +N / -N / 0
        const change = Number(player.change);
        ctx.textAlign = 'right';
        ctx.font = font(19, true);
        if (Number.isFinite(change)) {
            ctx.fillStyle = change > 0 ? '#57F287' : change < 0 ? '#ED4245' : '#949ba4';
            ctx.fillText((change > 0 ? '+' : '') + change, changeRight, cy);
        } else {
            ctx.fillStyle = '#6d6f78';
            ctx.fillText('—', changeRight, cy);
        }
    });

    // ---- итоги + футер ----
    if (totals) {
        ctx.font = font(20, true);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const totalChange = Number(totals.change);
        const changeSuffix = Number.isFinite(totalChange)
            ? ' · рейтинг: ' + (totalChange > 0 ? '+' : '') + totalChange
            : '';
        ctx.fillText(
            'Итого: ' + fmt(totals.kills) + ' килов / ' + fmt(totals.deaths) + ' смертей / ' +
            fmt(totals.battles) + ' боёв' + changeSuffix,
            PAD,
            TOTALS_Y
        );
    }

    ctx.font = font(16, false);
    ctx.fillStyle = '#6d6f78';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('Источник: BeKuT SaN', WIDTH - PAD, HEIGHT - 16);

    return canvas.toBuffer('image/png');
}
