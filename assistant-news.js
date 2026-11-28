// Новости War Thunder для «Адъютанта».
//
// Лента читается с официальной русскоязычной страницы War Thunder. Новости
// кэшируются в памяти и на диске, поэтому ответ не зависит от того, успел ли
// сайт ответить в конкретный момент. Текст новости не пересказывается
// «свободной моделью»: заголовки, даты, ссылки и краткое содержание берутся
// только из публикации, чтобы не придумывать патчи и обещания разработчиков.

import axios from 'axios';
import * as cheerio from 'cheerio';
import fs from 'node:fs/promises';
import path from 'node:path';

const NEWS_PAGE_URL = 'https://warthunder.com/ru/news/';
const NEWS_ORIGIN = 'https://warthunder.com';
const NEWS_TTL_MS = 10 * 60 * 1000;
const NEWS_FAIL_TTL_MS = 2 * 60 * 1000;
const ARTICLE_TTL_MS = 30 * 60 * 1000;
const NEWS_LIMIT = 12;
const REQUEST_TIMEOUT_MS = 12000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const DATA_FILE = path.join(process.env.DATA_DIR || path.resolve('data'), 'assistant-news.json');

const SKIP_HEADING = /^(техника|события|взгляд на 2027 год|до следующего раза|напоминаем про наши наборы|читайте также|комментарии|итоги|заключение)$/i;
const SKIP_PARAGRAPH = /(обратите внимание|war thunder постоянно развивается|читайте также|подписывайтесь|следите за новостями|присоединяйтесь к обсуждению|комментари|напоминаем про наши наборы|до следующего раза|всем привет)/i;
const PROMO_HEADING = /(наклейк|набор|пропуск|магазин|скидк|акци|турнир|киберспорт|розыгрыш|подарок)/i;
const LIST_INTENT = /(что нового|что слышно|последн[а-яё]*\s+новост|новост[а-яё]*|лент[а-яё]*|что вышло|что выпустили|что там нового|какие новости|что по новостям|анонс[а-яё]*)/i;
const DETAIL_INTENT = /(перескаж|вкратц|подробн|о чем|о чём|расскаж|уточни|что там будет|что именно|какие подробности|что пишут|что говорят)/i;
const STOP_WORDS = new Set([
    'что', 'как', 'где', 'когда', 'почему', 'зачем', 'про', 'для', 'это', 'там', 'тут',
    'нового', 'новости', 'новость', 'лента', 'ленте', 'последние', 'последняя', 'свежие',
    'свежее', 'расскажи', 'перескажи', 'вкратце', 'подробнее', 'будет', 'вышло', 'вышел',
    'вышла', 'выпустили', 'анонс', 'какие', 'какой', 'какая', 'есть', 'или', 'еще', 'ещё',
    'уже', 'очень', 'можно', 'нужно', 'сайт', 'игра', 'игре', 'war', 'thunder', 'адъютант',
]);

let newsCache = { at: 0, items: [], failedAt: 0 };
let newsInflight = null;
let diskLoaded = false;
let diskItems = [];
const articleCache = new Map();

function cleanText(value) {
    return String(value || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeText(value) {
    return cleanText(value).toLowerCase().replace(/ё/g, 'е');
}

function shorten(value, max = 240) {
    const text = cleanText(value);
    if (!text || text.length <= max) return text;
    const slice = text.slice(0, max);
    const cut = Math.max(
        slice.lastIndexOf('. '),
        slice.lastIndexOf('! '),
        slice.lastIndexOf('? '),
        slice.lastIndexOf('; '),
        slice.lastIndexOf(', '),
        slice.lastIndexOf(' '),
    );
    const result = (cut > max * 0.55 ? slice.slice(0, cut) : slice).replace(/[.,;:!?\-–—]+$/, '');
    return result + '…';
}

function absoluteUrl(value) {
    const href = cleanText(value);
    if (!href) return '';
    if (/^https?:\/\//i.test(href)) return href;
    return NEWS_ORIGIN + (href.startsWith('/') ? href : '/' + href);
}

function newsIdFromUrl(url) {
    const match = String(url || '').match(/\/news\/([^/?#]+)/i);
    return match ? match[1] : '';
}

function parseNewsPage(html) {
    const $ = cheerio.load(html);
    const items = [];
    const seen = new Set();
    $('.showcase__item.widget').each((_, element) => {
        const href = $(element).find('a.widget__link').first().attr('href');
        const title = cleanText($(element).find('.widget__title').first().text());
        const summary = cleanText($(element).find('.widget__comment').first().text());
        const date = cleanText($(element).find('.widget-meta__item--right').first().text());
        const url = absoluteUrl(href);
        const id = newsIdFromUrl(url);
        if (!url || !id || !title || seen.has(id)) return;
        seen.add(id);
        items.push({ id, title, summary, date, url });
    });
    return items.slice(0, NEWS_LIMIT);
}

function parseArticle(html, item) {
    const $ = cheerio.load(html);
    const root = $('.article').first();
    if (!root.length) {
        return { headings: [], paragraphs: [], summary: item.summary || '', code: '' };
    }

    root.find('.e-accentBlock, .e-galleryWrapper, .e-figure, .article-meta, .breadcrumbs, script, style, .e-video, .e-embed').remove();

    const headings = [];
    root.find('h2, h3').each((_, element) => {
        const text = cleanText($(element).text());
        if (!text || text.length < 4 || text.length > 110) return;
        if (SKIP_HEADING.test(text)) return;
        if (!headings.includes(text)) headings.push(text);
    });

    const paragraphs = [];
    root.find('p, li').each((_, element) => {
        const text = cleanText($(element).text());
        if (!text || text.length < 35) return;
        if (SKIP_PARAGRAPH.test(text)) return;
        if (!paragraphs.includes(text)) paragraphs.push(text);
    });

    let code = '';
    for (const paragraph of paragraphs) {
        const match = paragraph.match(/(?:код[а-яё]*\s+)([A-ZА-ЯЁ0-9]{6,})/);
        if (match) {
            code = match[1];
            break;
        }
    }

    const intro = paragraphs.slice(0, 4);
    const features = headings.filter(heading => !PROMO_HEADING.test(heading) && !/^планы на следующее/i.test(heading));
    const keyHeadings = (features.length >= 2 ? features : headings).slice(0, 5);

    let summary = '';
    if (keyHeadings.length >= 2) {
        summary = 'Если коротко: ' + keyHeadings
            .map(heading => heading.charAt(0).toLowerCase() + heading.slice(1))
            .join('; ') + '.';
        if (intro[0]) summary += ' ' + shorten(intro[0], 220);
    } else {
        summary = shorten(intro.slice(0, 2).join(' '), 420) || item.summary || '';
    }
    if (code) summary += ` Наклейки по коду ${code}.`;

    return { headings, paragraphs, summary: cleanText(summary), code };
}

async function loadDisk() {
    if (diskLoaded) return;
    diskLoaded = true;
    try {
        const raw = JSON.parse(await fs.readFile(DATA_FILE, 'utf8'));
        if (Array.isArray(raw?.items)) {
            diskItems = raw.items
                .filter(item => item && item.id && item.title && item.url)
                .slice(0, NEWS_LIMIT);
        }
    } catch {
        diskItems = [];
    }
    if (!newsCache.items.length && diskItems.length) {
        newsCache = { at: 0, items: diskItems, failedAt: 0 };
    }
}

async function saveDisk(items) {
    try {
        await fs.mkdir(path.dirname(DATA_FILE), { recursive: true });
        await fs.writeFile(DATA_FILE, JSON.stringify({ savedAt: new Date().toISOString(), items }, null, 2));
    } catch {
        // Кэш на диске — необязательный: в памяти новости уже есть.
    }
}

async function fetchNewsPage() {
    const response = await axios.get(NEWS_PAGE_URL, {
        timeout: REQUEST_TIMEOUT_MS,
        headers: {
            'User-Agent': UA,
            'Accept-Language': 'ru-RU,ru;q=0.9',
            Accept: 'text/html,application/xhtml+xml',
        },
        responseType: 'text',
        maxRedirects: 4,
        validateStatus: status => status >= 200 && status < 400,
    });
    return parseNewsPage(response.data);
}

export async function getAssistantNews(options = {}) {
    const limit = Math.max(1, Math.min(NEWS_LIMIT, Number(options.limit) || 8));
    const force = options.force === true;
    await loadDisk();

    const now = Date.now();
    const freshEnough = newsCache.items.length && now - newsCache.at < NEWS_TTL_MS;
    if (!force && freshEnough) return newsCache.items.slice(0, limit);
    if (!force && newsCache.failedAt && now - newsCache.failedAt < NEWS_FAIL_TTL_MS) {
        return (newsCache.items.length ? newsCache.items : diskItems).slice(0, limit);
    }

    if (!newsInflight) {
        newsInflight = fetchNewsPage()
            .then(items => {
                if (items.length) {
                    newsCache = { at: Date.now(), items, failedAt: 0 };
                    saveDisk(items).catch(() => {});
                } else {
                    newsCache.failedAt = Date.now();
                }
                return items;
            })
            .catch(error => {
                newsCache.failedAt = Date.now();
                console.warn('Assistant news error:', error.message);
                return [];
            })
            .finally(() => {
                newsInflight = null;
            });
    }

    const fetched = await newsInflight;
    const items = fetched.length
        ? fetched
        : (newsCache.items.length ? newsCache.items : diskItems);
    return items.slice(0, limit);
}

async function getArticleDetails(item) {
    if (!item || !item.url) {
        return { headings: [], paragraphs: [], summary: item?.summary || '', code: '' };
    }
    const cached = articleCache.get(item.id);
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    try {
        const response = await axios.get(item.url, {
            timeout: REQUEST_TIMEOUT_MS,
            headers: {
                'User-Agent': UA,
                'Accept-Language': 'ru-RU,ru;q=0.9',
                Accept: 'text/html,application/xhtml+xml',
            },
            responseType: 'text',
            maxRedirects: 4,
            validateStatus: status => status >= 200 && status < 400,
        });
        const value = parseArticle(response.data, item);
        articleCache.set(item.id, { value, expiresAt: Date.now() + ARTICLE_TTL_MS });
        while (articleCache.size > 30) {
            articleCache.delete(articleCache.keys().next().value);
        }
        return value;
    } catch {
        return { headings: [], paragraphs: [], summary: item.summary || '', code: '' };
    }
}

function extractTokens(value) {
    return normalizeText(value)
        .split(/[^a-zа-я0-9]+/i)
        .filter(token => token.length >= 3 && !STOP_WORDS.has(token))
        .slice(0, 10);
}

function stemToken(value) {
    const token = normalizeText(value);
    if (token.length <= 4) return token;
    return token.replace(/(иями|ями|ами|ией|ей|ой|ий|ый|ая|яя|ое|ее|ые|ие|ую|юю|ах|ях|ам|ям|ом|ем|ов|ев|ии|ия|ию|ь|ы|и|а|я|у|ю|е|о)$/u, '');
}

function tokenMatches(haystack, token) {
    if (haystack.includes(token)) return true;
    const stem = stemToken(token);
    return stem.length >= 4 && haystack.includes(stem);
}

function lastNewsIds(history) {
    const list = Array.isArray(history) ? history : [];
    for (let index = list.length - 1; index >= 0; index -= 1) {
        const item = list[index];
        if (!item || item.role !== 'assistant') continue;
        if (Array.isArray(item.newsIds) && item.newsIds.length) {
            return item.newsIds.map(String).filter(Boolean).slice(0, 4);
        }
    }
    return [];
}

function lastNewsTitles(history) {
    const list = Array.isArray(history) ? history : [];
    for (let index = list.length - 1; index >= 0; index -= 1) {
        const item = list[index];
        if (!item || item.role !== 'assistant') continue;
        if (Array.isArray(item.newsTitles) && item.newsTitles.length) {
            return item.newsTitles.map(String).filter(Boolean).slice(0, 4);
        }
    }
    return [];
}

function findTargetInItems(text, items, history) {
    const tokens = extractTokens(text);
    let best = null;
    let bestScore = 0;
    for (const item of items) {
        const haystack = normalizeText(`${item.title} ${item.summary}`);
        let score = 0;
        for (const token of tokens) {
            if (tokenMatches(haystack, token)) score += token.length >= 5 ? 3 : 1;
        }
        if (score > bestScore) {
            best = item;
            bestScore = score;
        }
    }
    if (best && bestScore >= 2) return best;

    const ids = lastNewsIds(history);
    if (ids.length) {
        const byId = items.find(item => ids.includes(item.id));
        if (byId) return byId;
    }

    // Если идентификаторов нет, но известен заголовок одной новости,
    // находим её по точному названию. Список из нескольких заголовков
    // не угадываем — для него выше срабатывает уточнение.
    const titles = lastNewsTitles(history);
    if (titles.length === 1) {
        const byTitle = items.find(item => normalizeText(item.title) === normalizeText(titles[0]));
        if (byTitle) return byTitle;
    }

    // Старые клиенты могли не присылать newsIds — вытаскиваем заголовок
    // из последнего сообщения помощника.
    const list = Array.isArray(history) ? history : [];
    for (let index = list.length - 1; index >= 0; index -= 1) {
        const message = list[index];
        if (!message || message.role !== 'assistant') continue;
        const match = String(message.text || '').match(/📰\s*«([^»]+)»/);
        if (!match) continue;
        const title = normalizeText(match[1]);
        const byTitle = items.find(item => normalizeText(item.title) === title);
        if (byTitle) return byTitle;
        break;
    }
    return null;
}

async function findTargetInDetails(tokens, items) {
    if (!tokens.length) return null;
    const candidates = items.slice(0, 5);
    const details = await Promise.all(candidates.map(item => getArticleDetails(item)));
    let best = null;
    let bestScore = 0;
    for (let index = 0; index < candidates.length; index += 1) {
        const detail = details[index];
        if (!detail) continue;
        const haystack = normalizeText([
            detail.summary,
            ...detail.headings,
            ...detail.paragraphs.slice(0, 8),
        ].join(' '));
        let score = 0;
        for (const token of tokens) {
            if (tokenMatches(haystack, token)) score += token.length >= 5 ? 3 : 1;
        }
        if (score > bestScore) {
            best = candidates[index];
            bestScore = score;
        }
    }
    return bestScore >= 2 ? best : null;
}

function speechTitle(value) {
    return cleanText(value).replace(/[.!?…]+$/u, '');
}

function buildListAnswer(items) {
    const picked = items.slice(0, 4);
    const cards = picked.map(item => ({
        id: item.id,
        title: item.title,
        summary: shorten(item.summary, 260),
        date: item.date,
        url: item.url,
    }));
    const titles = picked.slice(0, 3).map(item => speechTitle(item.title)).join('; ');
    return {
        text: '📰 Свежее из ленты War Thunder — собрала главное ниже 👇',
        speech: `Свежее из ленты: ${titles}. Подробности — в ленте новостей.`,
        data: true,
        news: cards,
        newsIds: cards.map(card => card.id),
    };
}

function buildClarifyAnswer(items) {
    const picked = items.slice(0, 4);
    return {
        text: '📰 Какую новость пересказать? В ленте несколько — назовите заголовок 👇',
        speech: `Какую новость пересказать? В ленте несколько: ${picked.map(item => speechTitle(item.title)).join('; ')}.`,
        data: true,
        news: picked.map(item => ({
            id: item.id,
            title: item.title,
            summary: shorten(item.summary, 200),
            date: item.date,
            url: item.url,
        })),
        newsIds: picked.map(item => item.id),
    };
}

function buildSingleAnswer(item, details, detailed) {
    const summary = cleanText(details?.summary || item.summary || 'Подробностей пока нет.');
    const card = {
        id: item.id,
        title: item.title,
        summary: shorten(summary, 520),
        date: item.date,
        url: item.url,
    };
    const lead = detailed
        ? '📰 Если коротко, главное там такое 👇'
        : '📰 Нашла новость — вот главное 👇';
    return {
        text: lead,
        speech: `${speechTitle(item.title)}. ${shorten(summary, 340)}`,
        data: true,
        news: [card],
        newsIds: [item.id],
    };
}

function noNewsAnswer() {
    return {
        text: '📰 Лента новостей сейчас недоступна — сайт War Thunder не отвечает. Попробуйте через пару минут.',
        speech: 'Лента новостей сейчас недоступна. Попробуйте через пару минут.',
        data: true,
        news: [],
        newsIds: [],
    };
}

export function wantsNews(message) {
    const text = normalizeText(message);
    if (!text) return false;
    if (/(вступ|заявк|кабинет|тикет|состав|полк|бо[йя]|техник|очк|рейтинг)/.test(text)
        && !/(новост|обновлен|патч|анонс|ивент|событи|лент)/.test(text)) {
        return false;
    }
    return /(новост|что нового|что слышно|что там нового|лент[а-я]*|последн[а-я]*\s+(?:новост|событ|обновлен)|что вышло|что выпустили|что анонсир|анонс|патч|обновлен|ивент|событи|разведка доложила)/.test(text);
}

export function wantsNewsFollowUp(message, history) {
    const text = normalizeText(message);
    if (!text) return false;
    const list = Array.isArray(history) ? history : [];
    let last = null;
    for (let index = list.length - 1; index >= 0; index -= 1) {
        if (list[index] && list[index].role === 'assistant') {
            last = list[index];
            break;
        }
    }
    if (!last) return false;
    const hasNews = last.news === true
        || (Array.isArray(last.newsIds) && last.newsIds.length > 0)
        || /📰/.test(String(last.text || ''));
    if (!hasNews) return false;

    // «А что с требованиями?» после новости — это новый вопрос о полке,
    // а не продолжение новостной темы. Явные новостные слова оставляем.
    const offTopic = /(вступ|заявк|кабинет|тикет|состав|полк|бо[йя]|техник|очк|рейтинг|требован|командир|офицер|роли|возраст|к\/д|микрофон|ветк)/;
    const newsWords = /(новост|обновлен|патч|анонс|ивент|событи|лент|перескаж|вкратц|подробн)/;
    if (offTopic.test(text) && !newsWords.test(text)) return false;

    const tokens = extractTokens(text);
    const titles = lastNewsTitles(history);
    const titleHaystack = normalizeText(titles.join(' '));
    const titleMatch = tokens.length > 0
        && titleHaystack
        && tokens.some(token => tokenMatches(titleHaystack, token));
    const detailed = /(перескаж|вкратц|подробн|что там|что ещё|что еще|а что|расскаж|уточни|какие подробности|о чем|о чём|что будет|что именно|что пишут|что говорят)/.test(text);

    // После одной новости «подробнее» и «а что с наклейками?» относятся
    // к ней. После списка уточняем: без названия темы непонятно, какую
    // новость пересказывать.
    if (detailed && (lastNewsIds(history).length === 1 || !tokens.length || titleMatch)) {
        return true;
    }
    return Boolean(titleMatch);
}

export async function answerNewsQuestion(message, options = {}) {
    const text = normalizeText(message);
    const history = Array.isArray(options.history) ? options.history : [];
    const items = await getAssistantNews({ limit: 8 });
    if (!items.length) return noNewsAnswer();

    const tokens = extractTokens(text);
    const detailed = DETAIL_INTENT.test(text);
    const ids = lastNewsIds(history);

    // После списка из нескольких новостей «перескажи вкратце» относится
    // непонятно к какой — честнее уточнить, а не угадывать.
    if (detailed && !tokens.length && ids.length > 1) {
        const selected = items.filter(item => ids.includes(item.id));
        if (selected.length > 1) return buildClarifyAnswer(selected);
    }

    let target = findTargetInItems(text, items, history);
    if (!target && tokens.length) {
        target = await findTargetInDetails(tokens, items);
    }

    if (target && (tokens.length || detailed)) {
        const details = await getArticleDetails(target);
        return buildSingleAnswer(target, details, detailed);
    }

    return buildListAnswer(items);
}
