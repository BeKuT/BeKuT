// ============================================================
// replay-video.js — видео-повтор боя War Thunder.
//
// На вход приходит нормализованная игра из собственного .wrpl-парсера и режим:
//   ground — наземная техника;
//   air    — авиация.
//
// Модуль сам скачивает и разбирает .wrpl, рисует кадры на canvas
// и кодирует их в MP4 через ffmpeg-static. Готовый файл кэшируется
// на полчаса, чтобы повторное нажатие кнопки не рендерило видео заново.
// ============================================================
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { spawn } from 'child_process';
import { once } from 'events';
import { fileURLToPath } from 'url';
import ffmpegPath from 'ffmpeg-static';

import { loadCanvas, roundRect, fitText, font } from './regiment-image.js';
import { replayMapNameRu } from './replay-image.js';
import { parseFullReplay } from './wrpl/index.js';
import { renderReplayHeatmap } from './wt-api.js';
import {
    resolveVideoMap,
    levelSlugFromHeader,
    levelForMapName,
} from './replay-map-meta.js';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const LOCAL_MAP_DIR = path.join(MODULE_DIR, 'assets', 'replay-maps');
const VIDEO_CACHE_DIR = path.join(os.tmpdir(), 'haki-replay-videos');
const CARD_HEATMAP_DIR = path.join(os.tmpdir(), 'haki-replay-heatmaps');
const CARD_HEATMAP_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CARD_HEATMAP_FAIL_TTL_MS = 10 * 60 * 1000;
const CARD_HEATMAP_LIMIT = 60;
const cardHeatmapFailures = new Map();

const WIDTH = 1280;
const HEIGHT = 720;
const FPS = 20;
const MAP_W = 820;
const MAP_H = 720;
const MAP_AREA = 720;
const MAP_X = 50; // (MAP_W - MAP_AREA) / 2
const SIDEBAR_X = MAP_W;
const SIDEBAR_W = WIDTH - MAP_W;
const SIDEBAR_PAD = 26;
const INTRO_SEC = 2.0;
const OUTRO_SEC = 2.0;
const TARGET_CONTENT_SEC = 48;
const VIDEO_CACHE_TTL_MS = 30 * 60 * 1000;
const VIDEO_CACHE_LIMIT = 6;

const COLORS = {
    bg: '#090b0f',
    panel: '#111318',
    panel2: '#15181f',
    line: '#272b34',
    text: '#f1f5f9',
    textMuted: '#94a3b8',
    textDim: '#64748b',
    ally: '#4ade80',
    enemy: '#f87171',
    neutral: '#cbd5e1',
    gold: '#fbbf24',
    kill: '#fb7185',
};

const videoCache = new Map(); // key -> { createdAt, promise }
const mapPreviewCache = new Map(); // key -> { createdAt, buffer, promise }
const renderQueue = [];
let activeRenders = 0;
const MAP_PREVIEW_CACHE_TTL_MS = 30 * 60 * 1000;
const MAP_PREVIEW_CACHE_LIMIT = 16;

function normalizeName(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/\s+/g, ' ')
        .trim();
}

function cleanTag(value) {
    return String(value || '')
        .replace(/^[=!~\s]+|[=!~\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 18);
}

function formatTime(seconds) {
    const total = Math.max(0, Math.round(Number(seconds) || 0));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return m + ':' + String(s).padStart(2, '0');
}

function fmtNumber(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    if (Math.abs(n) >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + 'k';
    return String(Math.round(n));
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function hexToRgb(hex) {
    const raw = String(hex || '').replace('#', '');
    const value = raw.length === 3
        ? raw.split('').map(ch => ch + ch).join('')
        : raw.padEnd(6, '0').slice(0, 6);
    return {
        r: parseInt(value.slice(0, 2), 16) || 0,
        g: parseInt(value.slice(2, 4), 16) || 0,
        b: parseInt(value.slice(4, 6), 16) || 0,
    };
}

function rgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

function teamColor(team, info) {
    if (team && team === info.requestedTeam) return COLORS.ally;
    if (team && team === info.enemyTeam) return COLORS.enemy;
    return COLORS.neutral;
}

function isAirPlayer(player) {
    const type = String(player?.unitType || '').toLowerCase();
    const cls = String(player?.unitClass || '').toLowerCase();
    const vehicle = String(player?.vehicle || player?.unitId || '').toLowerCase();
    if (type === 'aircraft' || type === 'helicopter') return true;
    if (cls.includes('air') || cls.includes('heli')) return true;
    return /(^|[\s_-])(f-|j-|mig|su-|a-|b-|il-|yak|lagg|la-|p-|ki-|bf-|me-|fw-|ju-|he-|ta-|tu-|pe-|sb-|ar-|mb-|hurricane|spitfire|typhoon|tempest|corsair|hellcat|wildcat|bearcat|a6m|g4m|d3a|b5n|do-|hs-|sm-|mc-|re-|cr-|br-|po-|i-|i16|i15)/.test(vehicle)
        || vehicle.includes('helicopter')
        || vehicle.includes('heli');
}

// Порядок строк на карточке: авиация/вертолёты, затем ЗСУ, затем наземка.
// Номера на карте должны совпадать с номерами строк, поэтому используем
// ту же категоризацию, что и replay-image.js.
function cardCategoryRank(player) {
    const type = String(player?.unitType || '').toLowerCase();
    const cls = String(player?.unitClass || '').toLowerCase();
    if (type === 'helicopter' || cls.includes('helicopter')) return 0;
    if (type === 'aircraft') return 0;
    if (cls.includes('spaa') || cls.includes('anti-air') || cls.includes('sam')) return 1;
    if (type === 'tank' || type === 'ship') return 2;

    const vehicle = String(player?.vehicle || player?.unitId || '').toLowerCase();
    const aa = ['pantsir', 'gepard', 'tunguska', 'zsu', 'strela', 'igla', 'tor-m', 'tor m1', 'ztor', 'avenger', 'm163', 'm247', 'roland', 'crotale', '9k', 'sa-', 'rapier', 'starstreak', 'laurent', 'shilka', 'flak', 'ostwind', 'wirbelwind', 'kugel', 'ibis', 'deriva', 'laza', 'vtor', '2s6', '2s38', 'chapparal', 'adats', 'otomatic', 'lav-ad', 'type 93', 'pgz', 'wz305', 'sidam', 'falcon', 'za-35', 'za35', 'veak', 'duster'];
    const air = ['f-', 'j-', 'mig', 'su-', 'jas', 'rafale', 'typhoon', 'gripen', 'eurofighter', 'f/a', 'f-15', 'f-16', 'f-14', 'f-18', 'f-22', 'f-35', 'a-10', 'su-25', 'av-8', 'harrier', 'mirage', 'dagger', 'kfir', 'phantom', 'skyhawk', 'corsair', 'intruder', 'tornado', 'jaguar', 'hunter', 'mystere', 'vautour', 'helicopter', 'ka-', 'mi-', 'ah-', 'uh-', 'ch-', 'sh-', 'nh-', 'apache', 'cobra', 'blackhawk', 'gazelle', 'lynx', 'fennec', 'rq-', 'mq-', 'reaper', 'predator'];
    for (const key of aa) if (vehicle.includes(key)) return 1;
    for (const key of air) if (vehicle.includes(key)) return 0;
    return 2;
}

function playerKey(name) {
    return normalizeName(name).replace(/@(psn|live|nintendo|xbox)$/i, '');
}

// ------------------------------------------------------------------
// Очередь рендера: один рендер за раз, чтобы не забить CPU Railway.
// ------------------------------------------------------------------
function withRenderSlot(task) {
    return new Promise((resolve, reject) => {
        const run = async () => {
            activeRenders++;
            try {
                resolve(await task());
            } catch (e) {
                reject(e);
            } finally {
                activeRenders--;
                const next = renderQueue.shift();
                if (next) next();
            }
        };
        if (activeRenders < 1) run();
        else renderQueue.push(run);
    });
}

function videoCacheKey({ game, mode, tag, allySide }) {
    const sessionId = String(game?.sessionId || game?.id || '');
    const side = allySide === 'losers' ? 'losers' : 'winners';
    return sessionId + ':' + mode + ':' + normalizeName(tag) + ':' + side;
}

function cleanupVideoCache() {
    const now = Date.now();
    for (const [key, entry] of [...videoCache]) {
        if (now - entry.createdAt <= VIDEO_CACHE_TTL_MS) continue;
        videoCache.delete(key);
        entry.promise
            ?.then(result => fs.unlink(result.path).catch(() => {}))
            .catch(() => {});
    }
    if (videoCache.size <= VIDEO_CACHE_LIMIT) return;
    const oldest = [...videoCache.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
    for (const [key, entry] of oldest) {
        if (videoCache.size <= VIDEO_CACHE_LIMIT) break;
        videoCache.delete(key);
        entry.promise
            ?.then(result => fs.unlink(result.path).catch(() => {}))
            .catch(() => {});
    }
}

/**
 * Сгенерировать видео боя (или вернуть закэшированное).
 *
 * @param {object} params
 * @param {object} params.game              нормализованная игра из .wrpl
 * @param {'ground'|'air'} params.mode      что показывать
 * @param {string} [params.tag]             тег полка, для которого построен пост
 * @param {'winners'|'losers'|null} [params.allySide] за кого играл полк
 * @param {number} [params.partsCount]      последний индекс .wrpl
 * @param {object} [params.mission]         уже разобранный бой (для тестов)
 * @param {function} [params.onProgress]    прогресс
 * @param {AbortSignal} [params.signal]     отмена
 * @param {string} [params.outputPath]      свой путь для MP4
 * @returns {Promise<{path:string,fileName:string,width:number,height:number,fps:number,duration:number,size:number,mode:string}>}
 */
export async function renderReplayVideo({
    game,
    mode = 'ground',
    tag = '',
    allySide = null,
    partsCount = null,
    mission = null,
    onProgress = null,
    signal = null,
    outputPath = null,
} = {}) {
    if (!game) throw new Error('Нет данных боя для видео');
    if (mode !== 'ground' && mode !== 'air') throw new Error('Неизвестный режим видео');

    const key = videoCacheKey({ game, mode, tag, allySide });
    const hit = videoCache.get(key);
    if (hit && Date.now() - hit.createdAt < VIDEO_CACHE_TTL_MS) {
        return hit.promise;
    }

    cleanupVideoCache();
    const promise = withRenderSlot(() => generateVideo({
        game,
        mode,
        tag,
        allySide,
        partsCount,
        mission,
        onProgress,
        signal,
        outputPath,
    }));

    videoCache.set(key, {
        createdAt: Date.now(),
        game,
        mode,
        tag,
        allySide,
        promise,
    });

    try {
        return await promise;
    } catch (e) {
        videoCache.delete(key);
        throw e;
    }
}

/**
 * Static map preview generated from the local .wrpl parser. This is used by
 * replay cards; it does not call an external heatmap service.
 */
export async function renderReplayMapPreview({
    game,
    mode = 'ground',
    tag = '',
    allySide = null,
    partsCount = null,
    mission = null,
} = {}) {
    const sessionId = String(game?.sessionId || game?.id || '').trim();
    if (!game || !sessionId) return null;

    cleanupMapPreviewCache();
    const key = [
        sessionId,
        mode,
        normalizeName(tag),
        allySide === 'losers' ? 'losers' : 'winners',
    ].join(':');
    const cached = mapPreviewCache.get(key);
    if (cached && Date.now() - cached.createdAt < MAP_PREVIEW_CACHE_TTL_MS) {
        mapPreviewCache.delete(key);
        mapPreviewCache.set(key, cached);
        return cached.buffer || cached.promise;
    }

    const entry = { createdAt: Date.now(), buffer: null, promise: null };
    entry.promise = withRenderSlot(() => renderReplayMapPreviewUncached({
        game, mode, tag, allySide, partsCount, mission,
    }));
    mapPreviewCache.set(key, entry);

    try {
        const buffer = await entry.promise;
        if (!buffer) {
            mapPreviewCache.delete(key);
            return null;
        }
        entry.buffer = buffer;
        entry.promise = null;
        entry.createdAt = Date.now();
        cleanupMapPreviewCache();
        return buffer;
    } catch (error) {
        mapPreviewCache.delete(key);
        throw error;
    }
}

async function generateVideo({
    game,
    mode,
    tag,
    allySide,
    partsCount,
    mission,
    onProgress,
    signal,
    outputPath,
}) {
    const lib = await loadCanvas();
    if (!lib) throw new Error('Canvas недоступен на этой платформе');
    const { createCanvas, loadImage } = lib;

    const sessionId = String(game.sessionId || game.id || '').trim();
    if (!sessionId) throw new Error('В игре нет sessionId');

    const report = (phase, extra = {}) => {
        try {
            onProgress?.({ phase, ...extra });
        } catch { /* прогресс не должен ломать рендер */ }
    };

    report('parse', { percent: 0 });

    let parsed = mission;
    if (!parsed) {
        const normalizedParts = partsCount == null || partsCount === ''
            ? undefined
            : (Number.isFinite(Number(partsCount)) ? Number(partsCount) : undefined);
        const full = await parseFullReplay(sessionId, {
            partsCount: normalizedParts,
            onProgress: (p) => {
                if (p?.phase === 'parts') {
                    report('download', {
                        percent: p.total ? Math.round((p.current / p.total) * 100) : 0,
                        current: p.current,
                        total: p.total,
                    });
                } else if (p?.percent != null) {
                    report('parse', { percent: p.percent, note: p.note || '' });
                }
            },
            signal,
        });
        if (!full?.ok || !full.mission) {
            throw new Error('Не удалось разобрать полный повтор: ' + (full?.error || 'неизвестная ошибка'));
        }
        if (process.env.REPLAY_VIDEO_DEBUG) {
            console.log('[video] parsed', {
                sessionId,
                partsCount,
                parts: full.parts,
                packetBytes: full.packetBytes,
                level: full.header?.level,
                counts: full.mission?.meta?.counts,
            });
        }
        parsed = full.mission;
    }

    if (!parsed?.units?.length) throw new Error('В повторе нет техники');

    report('prepare', { percent: 100 });

    const level = levelSlugFromHeader(parsed.meta?.replayHeader?.level)
        || levelForMapName(game.match?.map_name || game.map_name || '');
    let mapInfo = resolveVideoMap({
        level,
        mapName: game.match?.map_name || game.map_name || '',
        mode,
    });

    const info = buildBattleInfo({ game, mission: parsed, mode, tag, allySide });
    const timeline = buildTimeline(parsed, info);
    if (process.env.REPLAY_VIDEO_DEBUG) {
        console.log('[video] timeline', timeline, 'units', parsed.units?.length, 'mode', mode);
    }
    const units = buildUnits(parsed, info, mode, mapInfo.bounds);
    const kills = buildKills(parsed, info, mode);

    if (!units.length) {
        // Не падаем: рисуем карту и сообщение, но всё равно отдаём видео.
        info.empty = true;
    }

    // В авиационных повторах наземка — это AI-цели, разбросанные по всему
    // миру. Тактическая карта танков покрывает лишь небольшой участок,
    // поэтому техника на ней оказывается за кадром. Если треки не
    // помещаются в границы танковой карты, показываем полную карту мира.
    if (mode === 'ground' && mapInfo.imageType === 'tank' && units.length) {
        const b = mapInfo.bounds;
        const margin = Math.max(1, ((b.x1 - b.x0) || 1) * 0.02);
        const inside = units.filter(unit =>
            unit.minX >= b.x0 - margin && unit.maxX <= b.x1 + margin
            && unit.minY >= b.z0 - margin && unit.maxY <= b.z1 + margin
        ).length;
        if (inside / units.length < 0.5) {
            mapInfo = resolveVideoMap({
                level,
                mapName: game.match?.map_name || game.map_name || '',
                mode: 'air',
            });
        }
    }

    const projectiles = buildProjectiles(parsed, info, units, kills, mode, mapInfo.bounds);
    if (process.env.REPLAY_VIDEO_DEBUG) {
        console.log('[video] units', units.length, 'kills', kills.length, 'projectiles', projectiles.length);
    }

    const mapBuffer = await loadMapBuffer(mapInfo).catch(() => null);
    let mapImg = null;
    if (mapBuffer) {
        try { mapImg = await loadImage(mapBuffer); } catch { mapImg = null; }
    }
    if (!mapImg) mapImg = makeFallbackMap(createCanvas, mapSeed(mapInfo.imageLevel));

    // Для наземного видео кадрируем карту по району боя, чтобы техника
    // не терялась на пустых краях. Для авиации показываем всю карту.
    const viewBounds = computeViewBounds(mapInfo.bounds, units, mode);
    mapInfo.viewBounds = viewBounds;
    prepareUnitProjection(units, viewBounds);

    info.unitsCount = units.length;
    info.movingCount = units.filter(unit => unit.moving).length;
    info.killsCount = kills.length;
    info.projectiles = projectiles;

    const fps = FPS;
    const contentSec = Math.max(1, (timeline.end - timeline.start) / timeline.speed);
    const totalSec = INTRO_SEC + contentSec + OUTRO_SEC;
    const totalFrames = Math.max(1, Math.ceil(totalSec * fps));

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');
    const mapPanel = createMapPanel(createCanvas, mapImg, mapInfo, info, viewBounds);

    const out = outputPath || path.join(
        VIDEO_CACHE_DIR,
        'replay-' + sessionId + '-' + mode + '-' + crypto.randomBytes(4).toString('hex') + '.mp4'
    );
    await fs.mkdir(path.dirname(out), { recursive: true });

    const ff = spawn(ffmpegPath, [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgba',
        '-s', WIDTH + 'x' + HEIGHT,
        '-r', String(fps),
        '-i', 'pipe:0',
        '-an',
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '26',
        '-maxrate', '1100k',
        '-bufsize', '2200k',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        out,
    ], { stdio: ['pipe', 'ignore', 'pipe'] });

    let ffError = '';
    ff.stderr.on('data', chunk => {
        ffError += chunk.toString('utf8');
        if (ffError.length > 8000) ffError = ffError.slice(-8000);
    });

    const ffDone = new Promise((resolve, reject) => {
        ff.once('error', reject);
        ff.once('close', code => {
            if (code === 0) resolve();
            else reject(new Error('ffmpeg завершился с кодом ' + code + ': ' + ffError.slice(-1200)));
        });
    });

    const writeFrame = async (buffer) => {
        if (!ff.stdin.writable) return;
        if (!ff.stdin.write(buffer)) await once(ff.stdin, 'drain');
    };

    try {
        for (let frame = 0; frame < totalFrames; frame++) {
            if (signal?.aborted) throw new Error('Рендер отменён');
            const tVideo = frame / fps;
            if (tVideo < INTRO_SEC) {
                drawIntro(ctx, info, mapImg, tVideo);
            } else if (tVideo < INTRO_SEC + contentSec) {
                const battleT = timeline.start + (tVideo - INTRO_SEC) * timeline.speed;
                drawBattleFrame(ctx, {
                    info,
                    mapImg,
                    mapPanel,
                    mapInfo,
                    units,
                    kills,
                    battleT,
                    battleStart: timeline.start,
                    battleEnd: timeline.end,
                    speed: timeline.speed,
                    progress: (battleT - timeline.start) / Math.max(1, timeline.end - timeline.start),
                });
            } else {
                drawOutro(ctx, info, mapImg, mapPanel, mapInfo, units, kills, timeline, tVideo - INTRO_SEC - contentSec);
            }

            const buffer = canvas.data();
            await writeFrame(buffer);

            if (frame % 16 === 0 || frame === totalFrames - 1) {
                report('render', {
                    frame: frame + 1,
                    totalFrames,
                    percent: Math.round(((frame + 1) / totalFrames) * 100),
                });
            }
        }

        ff.stdin.end();
        await ffDone;
    } catch (e) {
        try { ff.stdin.destroy(); } catch {}
        try { ff.kill('SIGKILL'); } catch {}
        await fs.unlink(out).catch(() => {});
        throw e;
    }

    let stat = await fs.stat(out).catch(() => null);
    if (!stat || stat.size < 1024) {
        throw new Error('ffmpeg не создал видеофайл');
    }

    // Discord обычно принимает до 10 МБ. Если файл больше — быстро
    // перекодируем его в более лёгкую версию, не перерисовывая кадры.
    if (stat.size > 9.6 * 1024 * 1024) {
        const small = out.replace(/\.mp4$/i, '') + '-small.mp4';
        try {
            await runFfmpeg([
                '-y', '-hide_banner', '-loglevel', 'error',
                '-i', out,
                '-an',
                '-c:v', 'libx264',
                '-preset', 'veryfast',
                '-crf', '30',
                '-maxrate', '720k',
                '-bufsize', '1440k',
                '-pix_fmt', 'yuv420p',
                '-movflags', '+faststart',
                small,
            ], signal);
            const smallStat = await fs.stat(small);
            if (smallStat.size > 1024 && smallStat.size < stat.size) {
                await fs.unlink(out).catch(() => {});
                stat = smallStat;
                return finalize(small, stat.size);
            }
            await fs.unlink(small).catch(() => {});
        } catch {
            await fs.unlink(small).catch(() => {});
        }
    }

    return finalize(out, stat.size);

    function finalize(filePath, size) {
        report('done', { percent: 100 });
        const safe = String(tag || game.match?.winner_tag || 'replay')
            .replace(/[^\p{L}\p{N}._-]+/gu, '-')
            .slice(0, 40) || 'replay';
        return {
            path: filePath,
            fileName: 'replay-' + safe + '-' + (mode === 'ground' ? 'ground' : 'air') + '.mp4',
            width: WIDTH,
            height: HEIGHT,
            fps,
            duration: Math.round(totalSec * 10) / 10,
            size,
            mode,
        };
    }
}

function cleanupMapPreviewCache() {
    const now = Date.now();
    for (const [key, entry] of mapPreviewCache) {
        if (!entry.promise && now - entry.createdAt > MAP_PREVIEW_CACHE_TTL_MS) {
            mapPreviewCache.delete(key);
        }
    }
    while (mapPreviewCache.size > MAP_PREVIEW_CACHE_LIMIT) {
        const oldest = mapPreviewCache.keys().next().value;
        if (oldest === undefined) break;
        mapPreviewCache.delete(oldest);
    }
}

function cardHeatmapEnabled() {
    return String(process.env.REPLAY_CARD_HEATMAP ?? '1') !== '0';
}

function cardHeatmapFile(sessionId, mapType, requestedSide) {
    const safe = String(sessionId || '').replace(/[^a-zA-Z0-9_.-]/g, '_');
    return path.join(CARD_HEATMAP_DIR, `${safe}-${mapType}-${requestedSide || 'winners'}-v2.webp`);
}

// Цвета маршрутов на карте должны совпадать с колонками карточки:
// своя команда — зелёная, соперник — красная.
function buildCardHeatmapConfigs(info) {
    const configs = {};
    const allyColor = '#57F287';
    const enemyColor = '#ED4245';
    const add = (players, color) => {
        for (const player of players || []) {
            const uid = player?.uid != null ? String(player.uid) : '';
            if (uid) configs[uid] = { color };
        }
    };
    const winnersColor = info.requestedTeam === info.winningTeam ? allyColor : enemyColor;
    add(info.winners, winnersColor);
    add(info.losers, winnersColor === allyColor ? enemyColor : allyColor);
    return configs;
}

let cardHeatmapCleanupAt = 0;

async function cleanupCardHeatmaps() {
    if (Date.now() - cardHeatmapCleanupAt < 60 * 60 * 1000) return;
    cardHeatmapCleanupAt = Date.now();
    let names = [];
    try { names = await fs.readdir(CARD_HEATMAP_DIR); } catch { return; }
    const entries = [];
    for (const name of names) {
        if (!name.endsWith('.webp')) continue;
        try {
            const stat = await fs.stat(path.join(CARD_HEATMAP_DIR, name));
            entries.push({ name, mtimeMs: stat.mtimeMs });
        } catch { /* файл уже удалён */ }
    }
    entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const now = Date.now();
    while (entries.length) {
        const oldest = entries[0];
        const expired = now - oldest.mtimeMs > CARD_HEATMAP_TTL_MS;
        if (!expired && entries.length <= CARD_HEATMAP_LIMIT) break;
        entries.shift();
        try { await fs.unlink(path.join(CARD_HEATMAP_DIR, oldest.name)); } catch { /* ignore */ }
    }
}

async function loadCardHeatmap(game, info, mapType) {
    if (!cardHeatmapEnabled()) return null;
    const sessionId = String(game?.sessionId || game?.id || '').trim();
    if (!sessionId) return null;

    const failureKey = `${sessionId}:${mapType}`;
    const failedAt = cardHeatmapFailures.get(failureKey);
    if (failedAt && Date.now() - failedAt < CARD_HEATMAP_FAIL_TTL_MS) return null;

    const file = cardHeatmapFile(sessionId, mapType, info.requestedSide);
    try {
        const stat = await fs.stat(file);
        if (Date.now() - stat.mtimeMs <= CARD_HEATMAP_TTL_MS) {
            const cached = await fs.readFile(file);
            if (cached.length > 1024) return cached;
        }
    } catch { /* кэша ещё нет */ }

    const buffer = await renderReplayHeatmap({
        sessionId,
        mapType,
        playerConfigs: buildCardHeatmapConfigs(info),
    });
    if (!buffer) {
        cardHeatmapFailures.set(failureKey, Date.now());
        if (cardHeatmapFailures.size > 200) {
            const oldest = cardHeatmapFailures.keys().next().value;
            if (oldest !== undefined) cardHeatmapFailures.delete(oldest);
        }
        return null;
    }
    cardHeatmapFailures.delete(failureKey);

    try {
        await fs.mkdir(CARD_HEATMAP_DIR, { recursive: true });
        await fs.writeFile(file, buffer);
        cleanupCardHeatmaps().catch(() => {});
    } catch { /* кэш не критичен для карточки */ }
    return buffer;
}

async function renderReplayMapPreviewUncached({
    game,
    mode,
    tag,
    allySide,
    partsCount,
    mission,
}) {
    const lib = await loadCanvas();
    if (!lib) return null;
    const { createCanvas, loadImage } = lib;
    const sessionId = String(game?.sessionId || game?.id || '').trim();

    let parsed = mission;
    if (!parsed) {
        const normalizedParts = partsCount == null || partsCount === ''
            ? undefined
            : (Number.isFinite(Number(partsCount)) ? Number(partsCount) : undefined);
        const full = await parseFullReplay(sessionId, { partsCount: normalizedParts });
        if (!full?.ok || !full.mission) return null;
        parsed = full.mission;
    }

    const level = levelSlugFromHeader(parsed.meta?.replayHeader?.level)
        || levelForMapName(game.match?.map_name || game.map_name || '');
    let mapInfo = resolveVideoMap({
        level,
        mapName: game.match?.map_name || game.map_name || '',
        mode,
    });
    const info = buildBattleInfo({ game, mission: parsed, mode, tag, allySide });
    const timeline = buildTimeline(parsed, info);
    // На карточке боя показываем только игроков (без AI-наземки и декора):
    // у них есть номер в составе, поэтому маршруты читаются как разъезды.
    const units = buildUnits(parsed, info, mode, mapInfo.bounds)
        .filter(unit => (unit.num > 0 || unit.player) && unit.moving);
    const kills = buildKills(parsed, info, mode);
    if (!units.length) info.empty = true;
    if (process.env.REPLAY_CARD_HEATMAP_DEBUG === '1') {
        for (const unit of units) {
            const last = cardUnitEndIndex(unit);
            console.log('[unit]', unit.num, unit.team, unit.domain, unit.player || '-',
                'deathT', unit.deathT, 't0', unit.t0, 'n', unit.n,
                'end', last, 'lastWorld', unit.x[unit.n - 1], unit.y[unit.n - 1],
                'endWorld', last >= 0 ? [unit.x[last], unit.y[last]] : null);
        }
    }

    if (mode === 'ground' && mapInfo.imageType === 'tank' && units.length) {
        const bounds = mapInfo.bounds;
        const margin = Math.max(1, ((bounds.x1 - bounds.x0) || 1) * 0.02);
        const inside = units.filter(unit =>
            unit.minX >= bounds.x0 - margin && unit.maxX <= bounds.x1 + margin
            && unit.minY >= bounds.z0 - margin && unit.maxY <= bounds.z1 + margin
        ).length;
        if (inside / units.length < 0.5) {
            mapInfo = resolveVideoMap({
                level,
                mapName: game.match?.map_name || game.map_name || '',
                mode: 'air',
            });
        }
    }

    const projectiles = buildProjectiles(parsed, info, units, kills, mode, mapInfo.bounds);
    const battleT = timeline.start + (timeline.end - timeline.start) * 0.72;

    // Карточка боя использует реальную миникарту WTApi с маршрутами игроков:
    // она даёт ту же плотную топографию и сплошные линии, что и на референсе.
    // Если бой ещё не проиндексирован — откатываемся на стилизованную карту.
    let mapImg = null;
    let viewBounds = null;
    if (units.length) {
        const mapName = game.match?.map_name || game.map_name || '';
        const heatmapMode = units.some(unit => unit.domain === 'ground') ? 'ground' : 'air';
        const heatmapMapInfo = resolveVideoMap({ level, mapName, mode: heatmapMode });
        const heatmapBuffer = await loadCardHeatmap(game, info, heatmapMode);
        if (heatmapBuffer) {
            try {
                const image = await loadImage(heatmapBuffer);
                if (image) {
                    mapImg = image;
                    mapInfo = heatmapMapInfo;
                    mapInfo.cardHeatmap = heatmapMode;
                    viewBounds = { ...mapInfo.bounds };
                }
            } catch { /* битый кэш — используем fallback */ }
        }
    }

    if (!mapImg) {
        mapImg = makeFallbackMap(createCanvas, mapSeed(mapInfo.imageLevel));
        viewBounds = computeViewBounds(mapInfo.bounds, units, mode, battleT);
    }

    if (process.env.REPLAY_VIDEO_DEBUG) {
        const moving = units.filter(unit => unit.moving);
        const ext = moving.reduce((acc, unit) => ({
            minX: Math.min(acc.minX, unit.minX),
            maxX: Math.max(acc.maxX, unit.maxX),
            minY: Math.min(acc.minY, unit.minY),
            maxY: Math.max(acc.maxY, unit.maxY),
        }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
        console.log('[preview] mode', mode, 'units', units.length, 'moving', moving.length,
            'ext', ext, 'view', viewBounds, 'mapBounds', mapInfo.bounds,
            'heatmap', Boolean(mapInfo.cardHeatmap));
    }
    mapInfo.cardPreview = true;
    mapInfo.viewBounds = viewBounds;
    prepareUnitProjection(units, viewBounds);
    info.unitsCount = units.length;
    info.movingCount = units.filter(unit => unit.moving).length;
    info.killsCount = kills.length;
    info.projectiles = projectiles;

    const canvas = createCanvas(WIDTH, HEIGHT);
    const ctx = canvas.getContext('2d');
    // На карточке фон рисуем целиком: маршруты уже впечатаны в миникарту
    // WTApi либо проецируются отдельно по району боя для fallback-карты.
    mapInfo.stretchBackground = true;
    const mapPanel = createMapPanel(createCanvas, mapImg, mapInfo, info, viewBounds);
    drawMapPanel(ctx, {
        info,
        mapImg,
        mapPanel,
        mapInfo,
        units,
        kills,
        battleT,
        battleStart: timeline.start,
        battleEnd: timeline.end,
        speed: timeline.speed,
    });

    const preview = createCanvas(MAP_W, MAP_H);
    preview.getContext('2d').drawImage(canvas, 0, 0, MAP_W, MAP_H, 0, 0, MAP_W, MAP_H);
    return preview.toBuffer('image/png');
}

function runFfmpeg(args, signal) {
    return new Promise((resolve, reject) => {
        const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
        let error = '';
        child.stderr.on('data', chunk => {
            error += chunk.toString('utf8');
            if (error.length > 4000) error = error.slice(-4000);
        });
        const onAbort = () => {
            try { child.kill('SIGKILL'); } catch {}
            reject(new Error('Рендер отменён'));
        };
        if (signal?.aborted) return onAbort();
        signal?.addEventListener?.('abort', onAbort, { once: true });
        child.once('error', reject);
        child.once('close', code => {
            signal?.removeEventListener?.('abort', onAbort);
            if (code === 0) resolve();
            else reject(new Error('ffmpeg: ' + error.slice(-800)));
        });
    });
}

// ------------------------------------------------------------------
// Метаданные боя: команды, теги, ростер.
// ------------------------------------------------------------------
function buildBattleInfo({ game, mission, mode, tag, allySide }) {
    const match = game?.match || {};
    const winners = (match.winning_team?.players || []).filter(p => p && (p.name || p.nick));
    const losers = (match.losing_team?.players || []).filter(p => p && (p.name || p.nick));

    const winningTeam = Number(winners.find(p => p.team != null)?.team) || 1;
    const losingTeam = Number(losers.find(p => p.team != null)?.team) || 2;
    const requestedSide = allySide === 'losers' ? 'losers' : 'winners';
    const requestedTeam = requestedSide === 'winners' ? winningTeam : losingTeam;
    const enemyTeam = requestedTeam === winningTeam ? losingTeam : winningTeam;

    const winnerTag = cleanTag(match.winner_tag || match.winning_squadron)
        || (requestedSide === 'winners' ? cleanTag(tag) : '')
        || 'TEAM 1';
    const loserTag = cleanTag(match.loser_tag || match.losing_squadron)
        || (requestedSide === 'losers' ? cleanTag(tag) : '')
        || 'TEAM 2';

    // Какой игровой команде соответствует mission side 'ally'.
    const playerTeam = new Map();
    for (const p of [...winners, ...losers]) {
        const key = playerKey(p.name || p.nick);
        if (key) playerTeam.set(key, Number(p.team) || (winners.includes(p) ? winningTeam : losingTeam));
    }
    const sideVotes = { ally: new Map(), enemy: new Map() };
    for (const unit of mission.units || []) {
        if (unit.domain !== 'air' || !unit.player) continue;
        const team = playerTeam.get(playerKey(unit.player));
        if (!team) continue;
        if (unit.side !== 'ally' && unit.side !== 'enemy') continue;
        const bucket = sideVotes[unit.side];
        bucket.set(team, (bucket.get(team) || 0) + 1);
    }
    const bestSide = (bucket, fallback) => {
        let best = fallback;
        let bestCount = -1;
        for (const [team, count] of bucket) {
            if (count > bestCount) { best = team; bestCount = count; }
        }
        return best;
    };
    const missionAllyTeam = bestSide(sideVotes.ally, winningTeam);
    const missionEnemyTeam = missionAllyTeam === winningTeam ? losingTeam : winningTeam;

    const rosterFor = (players, team) => {
        const list = players.map((p, index) => ({
            name: p.name || p.nick || '',
            vehicle: p.vehicle || p.unitId || '',
            unitType: p.unitType || '',
            unitClass: p.unitClass || '',
            team: Number(p.team) || team,
            order: index,
            kills: 0,
            num: index + 1,
        })).filter(p => p.name);

        list.sort((a, b) => {
            if (mode === 'all') {
                // Карточка боя: авиация → ЗСУ → наземка.
                const diff = cardCategoryRank(a) - cardCategoryRank(b);
                if (diff) return diff;
                return a.order - b.order;
            }
            const aAir = isAirPlayer(a) ? 0 : 1;
            const bAir = isAirPlayer(b) ? 0 : 1;
            if (aAir !== bAir) return mode === 'air' ? aAir - bAir : bAir - aAir;
            return a.order - b.order;
        });
        list.forEach((p, index) => { p.num = index + 1; });
        return list;
    };

    const rosterWinners = rosterFor(winners, winningTeam);
    const rosterLosers = rosterFor(losers, losingTeam);
    const allPlayers = [...rosterWinners, ...rosterLosers];
    const byName = new Map();
    for (const p of allPlayers) byName.set(playerKey(p.name), p);

    // Связь наземных юнитов с игроками через события убийств:
    // у наземки часто нет имени, но есть uid/groundUid.
    const uidInfo = new Map();
    for (const event of mission.events || []) {
        if (event.kind !== 'kill') continue;
        const actor = event.actor ? byName.get(playerKey(event.actor)) : null;
        const target = event.target ? byName.get(playerKey(event.target)) : null;
        if (actor && event.killerUid != null) uidInfo.set(String(event.killerUid), actor);
        if (target && event.victimUid != null) uidInfo.set(String(event.victimUid), target);
    }

    // Убийства из событий: и для строки ростера, и для итогового счёта.
    const kills = (mission.events || []).filter(e => e.kind === 'kill');
    const teamKills = { [winningTeam]: 0, [losingTeam]: 0 };
    for (const kill of kills) {
        const key = playerKey(kill.actor);
        const player = key ? byName.get(key) : null;
        if (player) {
            player.kills++;
            teamKills[player.team] = (teamKills[player.team] || 0) + 1;
        } else if (kill.killerUid != null) {
            const byUid = uidInfo.get(String(kill.killerUid));
            if (byUid) {
                byUid.kills++;
                teamKills[byUid.team] = (teamKills[byUid.team] || 0) + 1;
                continue;
            }
            // Наземные юниты часто без имени: считаем по team из unit.
            const unit = (mission.units || []).find(u =>
                (u.uid != null && String(u.uid) === String(kill.killerUid))
                || (u.groundUid != null && String(u.groundUid) === String(kill.killerUid))
            );
            const unitTeam = unit ? teamForUnit(unit, { missionAllyTeam, missionEnemyTeam }) : 0;
            if (unitTeam) teamKills[unitTeam] = (teamKills[unitTeam] || 0) + 1;
        }
    }

    for (const p of allPlayers) {
        const key = playerKey(p.name);
        p.teamColor = teamColor(p.team, { requestedTeam, enemyTeam });
        p.key = key;
    }

    const draw = Boolean(match.draw);
    const requestedTag = requestedSide === 'winners' ? winnerTag : loserTag;
    const enemyTag = requestedSide === 'winners' ? loserTag : winnerTag;

    return {
        game,
        mode,
        tag,
        match,
        winners,
        losers,
        winningTeam,
        losingTeam,
        requestedSide,
        requestedTeam,
        enemyTeam,
        missionAllyTeam,
        missionEnemyTeam,
        winnerTag,
        loserTag,
        requestedTag,
        enemyTag,
        rosterWinners,
        rosterLosers,
        byName,
        uidInfo,
        kills,
        teamKills,
        draw,
        mapName: replayMapNameRu(match.map_name || game?.map_name || ''),
        modeName: String(match.mission_mode || game?.mission_mode || 'Полковой бой'),
    };
}

function teamForUnit(unit, info) {
    if (unit.domain === 'ground' && (unit.groundTeam === 1 || unit.groundTeam === 2)) {
        return unit.groundTeam;
    }
    if (unit.domain === 'ground' && info.uidInfo) {
        const rec = info.uidInfo.get(String(unit.groundUid ?? unit.uid));
        if (rec) return rec.team;
    }
    if (unit.side === 'ally') return info.missionAllyTeam;
    if (unit.side === 'enemy') return info.missionEnemyTeam;
    return 0;
}

// ------------------------------------------------------------------
// Таймлайн: сжимаем бой до ~56 секунд.
// ------------------------------------------------------------------
function buildTimeline(mission, info) {
    const window = mission.meta?.window || {};
    let start = Number(window.t0) || 0;
    let end = Number(window.t1) || 0;
    let first = Infinity;
    let last = -Infinity;

    for (const unit of mission.units || []) {
        if (!Array.isArray(unit.x) || !Array.isArray(unit.y)) continue;
        const hz = Number(unit.hz) || 1;
        const t0 = Number(unit.t0) || 0;
        for (let i = 0; i < unit.x.length; i++) {
            if (unit.x[i] == null || unit.y[i] == null) continue;
            const t = t0 + i / hz;
            if (t < first) first = t;
            if (t > last) last = t;
            break;
        }
        for (let i = unit.x.length - 1; i >= 0; i--) {
            if (unit.x[i] == null || unit.y[i] == null) continue;
            const t = t0 + i / hz;
            if (t > last) last = t;
            break;
        }
    }

    if (Number.isFinite(first)) start = Math.max(start, first - 2);
    if (Number.isFinite(last)) end = Math.min(end || last + 3, last + 3);
    if (!(end > start)) {
        start = Number(window.t0) || 0;
        end = Number(window.t1) || start + 60;
    }

    const raw = Math.max(1, end - start);
    let speed = raw / TARGET_CONTENT_SEC;
    const nice = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60];
    speed = nice.reduce((best, value) => Math.abs(value - speed) < Math.abs(best - speed) ? value : best, 1);
    speed = clamp(speed, 1, 60);

    return { start, end, speed, raw };
}

// ------------------------------------------------------------------
// Юниты: компактные треки для отрисовки.
// ------------------------------------------------------------------
// Начало окна боя в абсолютных тиках повтора. Нужно, чтобы смерть
// юнита (deathTickRaw) перевести в секунды от начала окна.
function replayTickOffsetSec(mission) {
    const ticks = mission?.meta?.replayTicks;
    if (ticks?.tick0 != null && ticks?.secPerTick != null) {
        return Number(ticks.tick0) * Number(ticks.secPerTick);
    }
    const events = (mission?.events || []).filter(e =>
        e.kind === 'kill' && e.victimUid != null && Number.isFinite(Number(e.t))
    );
    if (!events.length) return 0;
    const diffs = [];
    for (const unit of mission?.units || []) {
        if (!unit.deathTickRaw) continue;
        const uid = String(unit.uid ?? unit.groundUid ?? '');
        if (!uid) continue;
        const event = events.find(e => String(e.victimUid) === uid);
        if (!event) continue;
        diffs.push(Number(unit.deathTickRaw) / 256000 - Number(event.t));
    }
    if (!diffs.length) return 0;
    diffs.sort((a, b) => a - b);
    return diffs[Math.floor(diffs.length / 2)];
}

function buildUnits(mission, info, mode, mapBounds = null) {
    const minSpan = mapBounds
        ? Math.min(
            Math.abs(Number(mapBounds.x1) - Number(mapBounds.x0)),
            Math.abs(Number(mapBounds.z1) - Number(mapBounds.z0)),
        )
        : 0;
    const moveThreshold = Math.max(20, Number.isFinite(minSpan) ? minSpan * 0.008 : 0);
    const deathOffset = replayTickOffsetSec(mission);
    const units = [];
    for (const unit of mission.units || []) {
        if (unit.hidden) continue;
        if (mode === 'ground' && unit.domain !== 'ground') continue;
        if (mode === 'air' && unit.domain !== 'air') continue;
        if (unit.static) continue;
        if (!Array.isArray(unit.x) || !Array.isArray(unit.y)) continue;
        const n = Math.min(unit.x.length, unit.y.length, unit.z?.length || Infinity);
        if (n < 2) continue;

        const vehicleName = String(unit.vehicleName || unit.vehicle || '');
        // Декор, мосты, дымовые маркеры и укрепления на карте боя только мешают.
        if (/^structures\//i.test(vehicleName)) continue;
        if (/^(fortification|bunker|pillbox|dummy)$/i.test(vehicleName)) continue;
        if (String(unit.class || '').toLowerCase() === 'fortification') continue;

        let valid = 0;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let i = 0; i < n; i++) {
            const x = unit.x[i];
            const y = unit.y[i];
            if (x == null || y == null) continue;
            valid++;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
        }
        if (valid < 2) continue;

        const hz = Number(unit.hz) || 1;
        const t0 = Number(unit.t0) || 0;
        const team = teamForUnit(unit, info);
        const playerKeyValue = unit.player ? playerKey(unit.player) : '';
        const identity = info.uidInfo?.get(String(unit.uid ?? unit.groundUid)) || null;
        const player = (playerKeyValue ? info.byName.get(playerKeyValue) : null) || identity;
        const teamFinal = team || identity?.team || 0;
        const moving = (maxX - minX) > moveThreshold || (maxY - minY) > moveThreshold;

        units.push({
            key: unit.key || unit.entityId || String(units.length),
            uid: unit.uid ?? unit.groundUid ?? null,
            domain: unit.domain,
            team: teamFinal,
            color: teamColor(teamFinal, info),
            player: unit.player || '',
            num: player?.num || 0,
            vehicle: vehicleName,
            x: unit.x,
            y: unit.y,
            z: unit.z || [],
            hdg: unit.hdg || [],
            t0,
            hz,
            n,
            moving,
            minX,
            maxX,
            minY,
            maxY,
            deathT: unit.deathTickRaw ? Number(unit.deathTickRaw) / 256000 - deathOffset : null,
            index: -1,
            px: null,
            py: null,
        });
    }

    units.sort((a, b) => {
        // Союзники рисуются поверх врагов, авиация — поверх наземки.
        const aOwn = a.team === info.requestedTeam ? 1 : 0;
        const bOwn = b.team === info.requestedTeam ? 1 : 0;
        if (aOwn !== bOwn) return aOwn - bOwn;
        const aAir = a.domain === 'air' ? 1 : 0;
        const bAir = b.domain === 'air' ? 1 : 0;
        return aAir - bAir;
    });

    return units;
}

// Один раз проецируем все точки треков в пиксели карты. Это сильно
// ускоряет отрисовку: в кадре больше не нужно пересчитывать координаты.
function computeViewBounds(bounds, units, mode, focusTime = null) {
    // Для авиации показываем всю карту. Для наземки и смешанного боя
    // кадрируем по маршрутам игроков, чтобы они не терялись на краях.
    if (mode === 'air' && focusTime == null) return bounds;
    const moving = units.filter(unit => unit.moving);
    if (!moving.length) return bounds;

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    // В смешанном бою самолёты могут улететь далеко от наземной группы и
    // растянуть кадр до размеров всей карты. Для карточки ориентируемся на
    // наземные разъезды, если они есть; авиация рисуется поверх и при
    // необходимости обрезается краем панели.
    const focusUnits = focusTime != null && moving.some(unit => unit.domain === 'ground')
        ? moving.filter(unit => unit.domain === 'ground')
        : moving;
    for (const unit of focusUnits) {
        if (focusTime != null) {
            // Карточка показывает момент боя: берём окно вокруг него, а не
            // весь путь самолёта через полкарты. Иначе наземные разъезды
            // превращаются в точку в центре.
            const fromSec = Number(focusTime) - 45;
            const toSec = Number(focusTime);
            const from = Math.max(0, Math.floor((fromSec - unit.t0) * unit.hz));
            const to = Math.min(unit.n - 1, Math.floor((toSec - unit.t0) * unit.hz));
            if (to < 0 || from > to) continue;
            const step = Math.max(1, Math.floor(unit.hz * 2));
            for (let i = from; i <= to; i += step) {
                const x = unit.x[i];
                const y = unit.y[i];
                if (x == null || y == null) continue;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
            continue;
        }
        minX = Math.min(minX, unit.minX);
        maxX = Math.max(maxX, unit.maxX);
        minY = Math.min(minY, unit.minY);
        maxY = Math.max(maxY, unit.maxY);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY)) return bounds;

    const fullX = Number(bounds.x1) - Number(bounds.x0);
    const fullZ = Number(bounds.z1) - Number(bounds.z0);
    if (!(fullX > 0) || !(fullZ > 0)) return bounds;

    let spanX = (maxX - minX) * 1.18;
    let spanZ = (maxY - minY) * 1.18;
    let side = Math.max(spanX, spanZ);
    // Для видео оставляем минимальный масштаб, чтобы наземка не «прыгала»
    // в кадре. Карточке нужен плотный кадр по разъездам.
    if (focusTime == null) side = Math.max(side, Math.min(fullX, fullZ) * 0.32);
    side = Math.min(side, fullX, fullZ);

    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let x0 = cx - side / 2;
    let z0 = cy - side / 2;
    if (x0 < bounds.x0) x0 = bounds.x0;
    if (z0 < bounds.z0) z0 = bounds.z0;
    if (x0 + side > bounds.x1) x0 = bounds.x1 - side;
    if (z0 + side > bounds.z1) z0 = bounds.z1 - side;

    return {
        x0,
        z0,
        x1: x0 + side,
        z1: z0 + side,
    };
}

function prepareUnitProjection(units, bounds) {
    const project = makeProjector(bounds);
    for (const unit of units) {
        const px = new Float32Array(unit.n);
        const py = new Float32Array(unit.n);
        for (let i = 0; i < unit.n; i++) {
            const x = unit.x[i];
            const y = unit.y[i];
            if (x == null || y == null) {
                px[i] = NaN;
                py[i] = NaN;
                continue;
            }
            px[i] = MAP_X + project.x(x);
            py[i] = project.y(y);
        }
        unit.px = px;
        unit.py = py;
    }
}


function unitIndexAt(unit, t) {
    if (t < unit.t0) return -1;
    const index = Math.floor((t - unit.t0) * unit.hz);
    if (index < 0) return -1;
    return Math.min(unit.n - 1, index);
}

function unitPointAt(unit, index) {
    if (index < 0 || index >= unit.n) return null;
    const x = unit.x[index];
    const y = unit.y[index];
    if (x == null || y == null) return null;
    return {
        x: Number(x),
        y: Number(y),
        z: unit.z[index] != null ? Number(unit.z[index]) : null,
    };
}

// ------------------------------------------------------------------
// События убийств.
// ------------------------------------------------------------------
function weaponKind(name) {
    const value = String(name || '').toLowerCase();
    if (/bomb|torpedo|mine|rocket|missile|aam|agm|atgm/.test(value)) return 'explosive';
    return 'gun';
}

function buildKills(mission, info, mode) {
    const modeUids = new Set();
    for (const unit of mission.units || []) {
        if (mode === 'ground' && unit.domain !== 'ground') continue;
        if (mode === 'air' && unit.domain !== 'air') continue;
        if (unit.uid != null) modeUids.add(String(unit.uid));
        if (unit.groundUid != null) modeUids.add(String(unit.groundUid));
        if (unit.entityId) modeUids.add(String(unit.entityId));
    }

    const list = [];
    for (const event of mission.events || []) {
        if (event.kind !== 'kill') continue;
        const x = Number(event.x);
        const y = Number(event.y);
        const z = Number(event.z);
        const actorKey = playerKey(event.actor);
        const targetKey = playerKey(event.target);
        const actor = (actorKey ? info.byName.get(actorKey) : null)
            || info.uidInfo?.get(String(event.killerUid)) || null;
        const target = (targetKey ? info.byName.get(targetKey) : null)
            || info.uidInfo?.get(String(event.victimUid)) || null;
        const inMode = modeUids.size === 0
            || modeUids.has(String(event.killerUid))
            || modeUids.has(String(event.victimUid))
            || (!event.killerUid && !event.victimUid);
        list.push({
            t: Number(event.t) || 0,
            x: Number.isFinite(x) ? x : null,
            y: Number.isFinite(y) ? y : null,
            z: Number.isFinite(z) ? z : null,
            actor: event.actor || actor?.name || '',
            target: event.target || target?.name
                || (event.targetVehicle || event.isPlayerTarget === false ? 'AI' : ''),
            actorVehicle: event.actorVehicle || '',
            targetVehicle: event.targetVehicle || '',
            weapon: event.weaponName || event.weapon || '',
            weaponKind: weaponKind(event.weaponName || event.weapon || ''),
            killerUid: event.killerUid ?? null,
            victimUid: event.victimUid ?? null,
            actorTeam: actor?.team || 0,
            targetTeam: target?.team || 0,
            actorColor: actor?.teamColor || COLORS.neutral,
            targetColor: target?.teamColor || COLORS.neutral,
            inMode,
        });
    }
    list.sort((a, b) => a.t - b.t);
    return list;
}

// ------------------------------------------------------------------
// Снаряды: трассеры очередей, ракеты и бомбы.
//
// В реплее нет готовых точек попадания, поэтому:
//   • для убийств рисуем трассер от стрелка к жертве;
//   • для подвесного вооружения — от точки пуска к цели (если рядом
//     есть убийство этого же стрелка) или вперёд по курсу;
//   • у исчезнувшего снаряда показываем вспышку попадания/взрыва.
// Анимация привязана к реальному времени видео, а не боя: иначе при
// ускорении ×20 снаряд пролетал бы быстрее одного кадра.
// ------------------------------------------------------------------
const PROJECTILE_FLIGHT_SEC = 0.52;
const IMPACT_SEC = 0.9;

function unitPosAt(unit, t) {
    const index = unitIndexAt(unit, t);
    if (index < 0) return null;
    const p = unitPointAt(unit, index);
    return p ? { x: p.x, y: p.y } : null;
}

function headingAt(unit, t) {
    const index = unitIndexAt(unit, t);
    if (index < 0) return null;
    const hdg = unit.hdg?.[index];
    if (hdg != null && hdg !== '' && Number.isFinite(Number(hdg))) return Number(hdg);
    const prev = unitPointAt(unit, Math.max(0, index - Math.round((unit.hz || 1) * 2)));
    const cur = unitPointAt(unit, index);
    if (!prev || !cur) return null;
    const dx = cur.x - prev.x;
    const dy = cur.y - prev.y;
    if (!dx && !dy) return null;
    return Math.atan2(dx, dy) * 180 / Math.PI;
}

function buildProjectiles(mission, info, units, kills, mode, mapBounds = null) {
    const list = [];
    const byUid = new Map();
    // На полной карте мира 900 м — это меньше 10 пикселей: пуля прячется
    // под иконкой самолёта. Растягиваем символическую трассу до ~26 px,
    // чтобы её было видно, но не превращаем в лазер через всю карту.
    const span = mapBounds
        ? Math.max(
            Math.abs(Number(mapBounds.x1) - Number(mapBounds.x0)),
            Math.abs(Number(mapBounds.z1) - Number(mapBounds.z0)),
        )
        : 0;
    const minShotDistance = Number.isFinite(span) && span > 0
        ? Math.max(900, span / MAP_AREA * 26)
        : 900;
    for (const unit of units) {
        if (unit.uid != null) byUid.set(String(unit.uid), unit);
        if (unit.groundUid != null) byUid.set(String(unit.groundUid), unit);
    }

    const nearUnit = (x, y, t, radius = 140) => {
        let best = radius;
        for (const unit of units) {
            if (!unit.moving) continue;
            const p = unitPosAt(unit, t);
            if (!p) continue;
            const d = Math.hypot(p.x - x, p.y - y);
            if (d < best) best = d;
        }
        return best < radius;
    };

    // Очереди и снаряды, которые привели к уничтожению техники.
    for (const kill of kills) {
        if (!kill.inMode || kill.x == null || kill.y == null) continue;
        const killer = kill.killerUid != null ? byUid.get(String(kill.killerUid)) : null;
        const victim = kill.victimUid != null ? byUid.get(String(kill.victimUid)) : null;
        const from = killer ? unitPosAt(killer, kill.t) : null;
        const to = victim ? unitPosAt(victim, kill.t) : { x: kill.x, y: kill.y };
        if (!from || !to) continue;
        const distance = Math.hypot(to.x - from.x, to.y - from.y);
        if (distance < 8) continue;
        list.push({
            kind: 'tracer',
            hitT: kill.t,
            flight: PROJECTILE_FLIGHT_SEC,
            from,
            to,
            color: kill.actorColor || COLORS.gold,
            impact: 'explosion',
            big: distance > 900 || kill.weaponKind === 'explosive',
        });
    }

    // Ракеты и бомбы из списка пусков.
    for (const shot of mission.shots || []) {
        const t = Number(shot.t);
        const x = Number(shot.x);
        const y = Number(shot.y);
        if (!Number.isFinite(t) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
        const shooter = shot.shooterUid != null ? byUid.get(String(shot.shooterUid)) : null;
        if (!shooter) continue;
        if (mode === 'ground' && shooter.domain !== 'ground') continue;
        if (mode === 'air' && shooter.domain !== 'air') continue;

        const kind = String(shot.template || '').toLowerCase();
        const isBomb = kind.includes('bomb') || kind.includes('torpedo');
        let to = null;
        let hitT = t + (isBomb ? 3.2 : 1.1);
        let impact = isBomb ? 'explosion' : 'hit';
        let big = isBomb;

        // Ищем убийство этого же стрелка вскоре после пуска — тогда
        // снаряд летит именно в точку попадания, а не «вперёд по курсу».
        let best = null;
        let bestDt = isBomb ? 30 : 9;
        for (const kill of kills) {
            if (!kill.inMode || kill.x == null || kill.y == null) continue;
            if (String(kill.killerUid) !== String(shot.shooterUid)) continue;
            const dt = kill.t - t;
            if (dt < -0.5 || dt > bestDt) continue;
            bestDt = dt;
            best = kill;
        }
        if (best) {
            to = { x: best.x, y: best.y };
            hitT = best.t;
            impact = 'explosion';
            big = true;
        } else {
            const hdg = headingAt(shooter, t);
            if (!Number.isFinite(hdg)) continue;
            const distance = isBomb
                ? Math.max(520, minShotDistance * 0.6)
                : minShotDistance;
            const rad = hdg * Math.PI / 180;
            to = {
                x: x + Math.sin(rad) * distance,
                y: y + Math.cos(rad) * distance,
            };
            if (nearUnit(to.x, to.y, hitT, Math.max(160, minShotDistance * 0.3))) {
                impact = 'hit';
            } else if (isBomb || /rocket|missile|torpedo/.test(kind)) {
                impact = 'explosion';
            } else {
                impact = 'ricochet';
            }
        }

        const distance = Math.hypot(to.x - x, to.y - y);
        if (distance < 20) continue;
        list.push({
            kind: isBomb ? 'bomb' : 'rocket',
            hitT,
            flight: isBomb ? 0.7 : 0.46,
            from: { x, y },
            to,
            color: COLORS.gold,
            impact,
            big,
        });
    }

    // Настоящие траектории ракет (если парсер их отдал).
    for (const missile of mission.missiles || []) {
        const n = Math.min(missile?.x?.length || 0, missile?.y?.length || 0, missile?.t?.length || 0);
        if (n < 2) continue;
        const from = { x: Number(missile.x[0]), y: Number(missile.y[0]) };
        const to = { x: Number(missile.x[n - 1]), y: Number(missile.y[n - 1]) };
        const hitT = Number(missile.t[n - 1]);
        if (!Number.isFinite(from.x) || !Number.isFinite(from.y) || !Number.isFinite(hitT)) continue;
        if (Math.hypot(to.x - from.x, to.y - from.y) < 20) continue;
        list.push({
            kind: 'missile',
            hitT,
            flight: 0.85,
            from,
            to,
            color: '#fde68a',
            impact: 'explosion',
            big: true,
        });
    }

    return list;
}

// ------------------------------------------------------------------
// Карты из локальных игровых ассетов. Если карты нет, вызывающий код
// рисует процедурный фон и маршруты из .wrpl — без внешних API.
// ------------------------------------------------------------------
async function loadMapBuffer(mapInfo) {
    for (const name of mapInfo.candidates || []) {
        const file = path.join(LOCAL_MAP_DIR, name);
        try {
            const buf = await fs.readFile(file);
            if (buf?.length > 1024) return buf;
        } catch { /* пробуем следующий */ }
    }
    return null;
}

function mapSeed(value) {
    let seed = 2166136261;
    for (const char of String(value || 'map')) {
        seed = Math.imul(seed ^ char.charCodeAt(0), 16777619) >>> 0;
    }
    return seed || 1;
}

function makeFallbackMap(createCanvas, seed = 1) {
    const size = 1024;
    const canvas = createCanvas(size, size);
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, size, size);
    gradient.addColorStop(0, '#858e62');
    gradient.addColorStop(0.48, '#707c52');
    gradient.addColorStop(1, '#586443');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    // Детерминированный топографический фон. Реальные игровые миникарты
    // берём из локальных assets; для отсутствующих уровней рисуем карту,
    // а не чёрную пустую сетку.
    let value = seed || 1;
    const random = () => {
        value = (value * 1664525 + 1013904223) % 4294967296;
        return value / 4294967296;
    };
    const terrainColors = [
        'rgba(42,57,35,0.20)',
        'rgba(145,143,91,0.22)',
        'rgba(111,127,72,0.24)',
        'rgba(173,157,103,0.15)',
    ];
    for (let i = 0; i < 150; i++) {
        const x = random() * size;
        const y = random() * size;
        const r = 22 + random() * 115;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, terrainColors[Math.floor(random() * terrainColors.length)]);
        g.addColorStop(1, 'rgba(85,101,62,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, y, r * (0.7 + random() * 0.8), r * (0.45 + random() * 0.6), random() * Math.PI, 0, Math.PI * 2);
        ctx.fill();
    }

    // Ломаные горизонтали напоминают рельеф, не маскируя маршруты реплея.
    ctx.lineWidth = 1.25;
    for (let i = 0; i < 20; i++) {
        const cx = random() * size;
        const cy = random() * size;
        const rx = 35 + random() * 150;
        const ry = 24 + random() * 115;
        const rotation = random() * Math.PI;
        ctx.strokeStyle = i % 3 === 0 ? 'rgba(37,53,32,0.20)' : 'rgba(205,195,142,0.18)';
        for (let ring = 0; ring < 3; ring++) {
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx * (0.52 + ring * 0.25), ry * (0.52 + ring * 0.25), rotation, 0, Math.PI * 2);
            ctx.stroke();
        }
    }

    // Несколько дорог/просек с тонкой светлой осью.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < 5; i++) {
        const sx = random() * size;
        const sy = random() * size;
        const ex = random() * size;
        const ey = random() * size;
        const c1x = sx + (random() - 0.5) * 420;
        const c1y = sy + (random() - 0.5) * 420;
        const c2x = ex + (random() - 0.5) * 420;
        const c2y = ey + (random() - 0.5) * 420;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
        ctx.strokeStyle = 'rgba(51,49,33,0.42)';
        ctx.lineWidth = 9 + random() * 5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
        ctx.strokeStyle = 'rgba(192,177,121,0.44)';
        ctx.lineWidth = 2.2;
        ctx.stroke();
    }

    // Штрихованные участки рельефа, как на тактической карте.
    for (let i = 0; i < 7; i++) {
        const cx = random() * size;
        const cy = random() * size;
        const rx = 35 + random() * 90;
        const ry = 25 + random() * 75;
        const rotation = random() * Math.PI;
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, rotation, 0, Math.PI * 2);
        ctx.clip();
        ctx.strokeStyle = 'rgba(31,43,28,0.24)';
        ctx.lineWidth = 2;
        for (let x = cx - rx - ry; x < cx + rx + ry; x += 14) {
            ctx.beginPath();
            ctx.moveTo(x, cy + ry);
            ctx.lineTo(x + ry * 2, cy - ry);
            ctx.stroke();
        }
        ctx.restore();
    }
    return canvas;
}

// ------------------------------------------------------------------
// Отрисовка.
// ------------------------------------------------------------------
function drawIntro(ctx, info, mapImg, t) {
    const fade = clamp(t / 0.55, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    if (mapImg) {
        drawImageCover(ctx, mapImg, 0, 0, WIDTH, HEIGHT, 0.22, 'blur(22px) brightness(0.42) saturate(0.75)');
    }

    const shade = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    shade.addColorStop(0, 'rgba(9,11,15,0.30)');
    shade.addColorStop(0.55, 'rgba(9,11,15,0.78)');
    shade.addColorStop(1, 'rgba(9,11,15,0.95)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Диагональные полосы цветов команд.
    ctx.save();
    ctx.translate(WIDTH * 0.72, HEIGHT * 0.2);
    ctx.rotate(-0.32);
    ctx.fillStyle = rgba(COLORS.ally, 0.18);
    ctx.fillRect(-40, 0, 26, 620);
    ctx.fillStyle = rgba(COLORS.enemy, 0.18);
    ctx.fillRect(0, 0, 26, 620);
    ctx.restore();

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    ctx.font = font(13, true);
    ctx.fillStyle = COLORS.ally;
    ctx.fillText('ПОВТОР БОЯ  ·  WAR THUNDER', 86, 238);

    ctx.font = font(54, true);
    ctx.fillStyle = COLORS.text;
    const title = info.winnerTag + '  vs  ' + info.loserTag;
    ctx.fillText(fitText(ctx, title, WIDTH - 172), 86, 302);

    ctx.font = font(20, false);
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText(fitText(ctx, info.mapName + '  ·  ' + info.modeName, WIDTH - 172), 86, 350);

    // Нижняя строка.
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(86, 590, WIDTH - 172, 1);

    ctx.font = font(13, true);
    ctx.fillStyle = COLORS.textMuted;
    const modeText = info.mode === 'ground' ? 'НАЗЕМНЫЕ СИЛЫ' : 'АВИАЦИЯ';
    ctx.fillText(modeText, 86, 625);

    ctx.textAlign = 'right';
    ctx.font = font(12, false);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('Haki  ·  видео-повтор', WIDTH - 86, 625);

    // Нижняя цветная полоса.
    const bar = ctx.createLinearGradient(0, 0, WIDTH, 0);
    bar.addColorStop(0, COLORS.ally);
    bar.addColorStop(0.5, rgba(COLORS.ally, 0.15));
    bar.addColorStop(0.5, rgba(COLORS.enemy, 0.15));
    bar.addColorStop(1, COLORS.enemy);
    ctx.fillStyle = bar;
    ctx.fillRect(0, HEIGHT - 3, WIDTH, 3);
    ctx.restore();
}

function drawOutro(ctx, info, mapImg, mapPanel, mapInfo, units, kills, timeline, t) {
    const battleT = timeline.end;
    drawBattleFrame(ctx, {
        info,
        mapImg,
        mapPanel,
        mapInfo,
        units,
        kills,
        battleT,
        battleStart: timeline.start,
        battleEnd: timeline.end,
        speed: timeline.speed,
        progress: 1,
    });

    const fadeIn = clamp(t / 0.45, 0, 1);
    const fadeOut = clamp((OUTRO_SEC - t) / 0.45, 0, 1);
    const alpha = Math.min(fadeIn, fadeOut);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(9,11,15,0.80)';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const requestedTag = info.requestedTag || 'TEAM';
    const won = !info.draw && info.requestedSide === 'winners';
    const lost = !info.draw && info.requestedSide !== 'winners';
    const verdict = info.draw ? 'НИЧЬЯ' : won ? 'ПОБЕДА' : 'ПОРАЖЕНИЕ';
    const color = info.draw ? COLORS.textMuted : won ? COLORS.ally : COLORS.enemy;

    ctx.font = font(14, true);
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText('ИТОГ БОЯ', WIDTH / 2, 258);

    ctx.font = font(56, true);
    ctx.fillStyle = color;
    ctx.fillText(verdict, WIDTH / 2, 324);

    ctx.font = font(30, true);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(requestedTag, WIDTH / 2, 380);

    const requestedKills = info.teamKills[info.requestedTeam] || 0;
    const enemyKills = info.teamKills[info.enemyTeam] || 0;
    ctx.font = font(20, true);
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText(info.requestedTag + '  ' + requestedKills + ' : ' + enemyKills + '  ' + info.enemyTag, WIDTH / 2, 430);

    ctx.font = font(12, false);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('Уничтожено наземной и воздушной техники', WIDTH / 2, 468);

    ctx.fillStyle = COLORS.line;
    ctx.fillRect(WIDTH / 2 - 220, 520, 440, 1);

    ctx.font = font(12, false);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('Haki  ·  War Thunder replay', WIDTH / 2, 548);
    ctx.restore();
}

function drawBattleFrame(ctx, {
    info,
    mapImg,
    mapPanel,
    mapInfo,
    units,
    kills,
    battleT,
    battleStart,
    battleEnd,
    speed,
    progress,
}) {
    ctx.save();
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    drawMapPanel(ctx, { info, mapImg, mapPanel, mapInfo, units, kills, battleT, battleStart, battleEnd, speed });
    drawSidebar(ctx, { info, units, kills, battleT, battleStart, battleEnd, speed, progress });

    // Мягкая виньетка на весь кадр.
    const vignette = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.3, WIDTH / 2, HEIGHT / 2, WIDTH * 0.62);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.restore();
}

// Статичная часть карты (фон, сетка, заголовок, компас и масштаб)
// рисуется один раз и потом просто копируется в каждый кадр.
function createMapPanel(createCanvas, mapImg, mapInfo, info, viewBounds) {
    const panel = createCanvas(MAP_W, MAP_H);
    const ctx = panel.getContext('2d');

    ctx.fillStyle = '#080a0e';
    ctx.fillRect(0, 0, MAP_W, MAP_H);

    if (mapImg) {
        // Размытый фон на боковых полях.
        drawImageCover(ctx, mapImg, 0, 0, MAP_W, MAP_H, 0.38, 'blur(22px) brightness(0.34) saturate(0.6)');

        // Чёткая карта, обрезанная по району боя.
        const full = mapInfo.bounds;
        const view = viewBounds || full;
        const fx = Number(full.x1) - Number(full.x0) || 1;
        const fz = Number(full.z1) - Number(full.z0) || 1;
        const iw = mapImg.width || mapImg.naturalWidth || 0;
        const ih = mapImg.height || mapImg.naturalHeight || 0;
        const u0 = clamp((view.x0 - full.x0) / fx, 0, 1);
        const u1 = clamp((view.x1 - full.x0) / fx, 0, 1);
        const v0 = clamp((full.z1 - view.z1) / fz, 0, 1);
        const v1 = clamp((full.z1 - view.z0) / fz, 0, 1);
        if (mapInfo.stretchBackground) {
            // Карточка боя: фон — стилизованная топографическая карта целиком.
            // Кадрирование по району боя оставляем для видео, иначе при
            // плотном кадре от топографии остаётся ровный зелёный прямоугольник.
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(mapImg, MAP_X, 0, MAP_AREA, MAP_AREA);
        } else if (iw && ih && u1 > u0 && v1 > v0) {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(
                mapImg,
                u0 * iw, v0 * ih, (u1 - u0) * iw, (v1 - v0) * ih,
                MAP_X, 0, MAP_AREA, MAP_AREA
            );
        }
    } else {
        ctx.fillStyle = '#10151b';
        ctx.fillRect(MAP_X, 0, MAP_AREA, MAP_AREA);
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        for (let i = 0; i <= 12; i++) {
            const p = MAP_X + (i / 12) * MAP_AREA;
            ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, MAP_AREA); ctx.stroke();
            const q = (i / 12) * MAP_AREA;
            ctx.beginPath(); ctx.moveTo(MAP_X, q); ctx.lineTo(MAP_X + MAP_AREA, q); ctx.stroke();
        }
    }

    // Сетка поверх карты. На карточке она не нужна: там уже есть
    // топография и маршруты, а сетка только шумит.
    if (!mapInfo.cardPreview) {
        ctx.strokeStyle = 'rgba(255,255,255,0.035)';
        ctx.lineWidth = 1;
        for (let i = 1; i < 8; i++) {
            const p = MAP_X + (i / 8) * MAP_AREA;
            ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, MAP_AREA); ctx.stroke();
            const q = (i / 8) * MAP_AREA;
            ctx.beginPath(); ctx.moveTo(MAP_X, q); ctx.lineTo(MAP_X + MAP_AREA, q); ctx.stroke();
        }
    }

    // Лёгкое затемнение краёв, чтобы карта не спорила с интерфейсом.
    const edgeAlpha = mapInfo.cardHeatmap ? 0.16 : mapInfo.cardPreview ? 0.26 : 0.34;
    const edge = ctx.createRadialGradient(MAP_X + MAP_AREA / 2, MAP_AREA / 2, MAP_AREA * 0.34, MAP_X + MAP_AREA / 2, MAP_AREA / 2, MAP_AREA * 0.72);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, `rgba(0,0,0,${edgeAlpha})`);
    ctx.fillStyle = edge;
    ctx.fillRect(MAP_X, 0, MAP_AREA, MAP_AREA);

    // Заголовок, компас и масштаб — только для видео. На карточке они
    // обрезаются при кадрировании и на референсе отсутствуют.
    if (!mapInfo.cardPreview) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = font(13, true);
        const title = fitText(ctx, info.mapName || 'Карта', 300);
        const titleWidth = Math.min(430, ctx.measureText(title).width + 42);
        ctx.fillStyle = 'rgba(8,10,14,0.74)';
        roundRect(ctx, 18, 16, titleWidth, 42, 10);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.stroke();

        ctx.fillStyle = COLORS.text;
        ctx.fillText(title, 32, 31);
        ctx.font = font(10, true);
        ctx.fillStyle = COLORS.textMuted;
        ctx.fillText(
            info.mode === 'ground' ? 'НАЗЕМКА' : info.mode === 'air' ? 'АВИАЦИЯ' : 'ВСЯ ТЕХНИКА',
            32,
            47
        );

        // Компас и масштаб.
        drawCompass(ctx, MAP_W - 48, 48);
        drawScaleBar(ctx, viewBounds || mapInfo.bounds, 22, MAP_H - 28);
    }

    // Лёгкая рамка панели.
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(0.5, 0.5, MAP_W - 1, MAP_H - 1);

    return panel;
}

function drawMapPanel(ctx, { info, mapImg, mapPanel, mapInfo, units, kills, battleT, battleStart, battleEnd, speed }) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, MAP_W, MAP_H);
    ctx.clip();

    if (mapPanel) {
        ctx.drawImage(mapPanel, 0, 0);
    } else {
        ctx.fillStyle = '#080a0e';
        ctx.fillRect(0, 0, MAP_W, MAP_H);
        if (mapImg) {
            ctx.drawImage(mapImg, MAP_X, 0, MAP_AREA, MAP_AREA);
        }
    }

    const project = makeProjector(mapInfo.viewBounds || mapInfo.bounds);
    const point = (x, y) => ({ x: MAP_X + project.x(x), y: project.y(y) });

    if (mapInfo.cardHeatmap) {
        // Маршруты уже нарисованы сервисом WTApi. Поверх ставим только
        // круглые номерки игроков — как на карточке-референсе.
        if (process.env.REPLAY_CARD_HEATMAP_DEBUG === '1') {
            drawCardDebugTrails(ctx, units);
        }
        drawCardRouteBadges(ctx, units, info, mapInfo);
    } else {
        // Маршруты.
        for (const unit of units) {
            if (!unit.moving) continue;
            const index = unitIndexAt(unit, battleT);
            if (index < 0) continue;
            const deathIndex = unit.deathT != null
                ? Math.floor((unit.deathT - unit.t0) * unit.hz)
                : Infinity;
            const visibleIndex = Math.min(index, deathIndex);
            if (visibleIndex < 1) continue;
            drawUnitTrail(ctx, unit, visibleIndex, info);
        }

        // Летящие снаряды: маленькая пулька с коротким хвостом.
        drawProjectiles(ctx, info.projectiles, point, battleT, speed);

        // Убийства: крестики на карте.
        for (const kill of kills) {
            if (!kill.inMode || kill.x == null || kill.y == null) continue;
            if (battleT < kill.t) continue;
            drawKillMarker(ctx, kill, point, battleT, speed);
        }

        // Сами юниты поверх маршрутов.
        for (const unit of units) {
            const index = unitIndexAt(unit, battleT);
            if (index < 0) continue;
            const deathIndex = unit.deathT != null
                ? Math.floor((unit.deathT - unit.t0) * unit.hz)
                : Infinity;
            if (index > deathIndex + unit.hz) continue;
            const p = unitScreenPointAt(unit, index);
            if (!p) continue;
            drawUnitMarker(ctx, unit, p, index, info);
        }

        // Вспышки от исчезнувших снарядов — поверх техники.
        drawImpacts(ctx, info.projectiles, point, battleT, speed);
    }

    // Пустое состояние: в повторе нет техники выбранного типа.
    if (info.empty) {
        const centerX = MAP_X + MAP_AREA / 2;
        const centerY = MAP_AREA / 2;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(8,10,14,0.82)';
        roundRect(ctx, centerX - 228, centerY - 48, 456, 96, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.stroke();
        ctx.font = font(20, true);
        ctx.fillStyle = COLORS.text;
        ctx.fillText('НЕТ ТЕХНИКИ ЭТОГО ТИПА', centerX, centerY - 14);
        ctx.font = font(12, false);
        ctx.fillStyle = COLORS.textMuted;
        ctx.fillText('В повторе не оказалось подходящих юнитов', centerX, centerY + 18);
    }

    // Метка времени в углу карты — только для видео.
    if (!mapInfo.cardPreview) {
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.font = font(13, true);
        ctx.fillStyle = 'rgba(8,10,14,0.72)';
        roundRect(ctx, MAP_W - 150, MAP_H - 48, 128, 30, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.stroke();
        ctx.fillStyle = COLORS.text;
        ctx.fillText(formatTime(battleT), MAP_W - 30, MAP_H - 33);
    }

    ctx.restore();
}

// Отладочный слой: наши треки поверх heatmap. Если линии совпадают,
// проекция и границы карты выбраны верно.
function drawCardDebugTrails(ctx, units) {
    ctx.save();
    ctx.strokeStyle = 'rgba(0,210,255,0.85)';
    ctx.lineWidth = 1.2;
    ctx.lineJoin = 'round';
    for (const unit of units) {
        if (unit.domain !== 'ground') continue;
        const end = cardUnitEndIndex(unit);
        if (end < 1) continue;
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= end; i++) {
            const p = unitScreenPointAt(unit, i);
            if (!p) { started = false; continue; }
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();

        // Конец нашего трека: на heatmap он должен совпасть с концом линии.
        const last = unitScreenPointAt(unit, end);
        if (last) {
            ctx.beginPath();
            ctx.arc(last.x, last.y, 4.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(0,210,255,0.9)';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#001318';
            ctx.stroke();
        }
    }
    ctx.restore();
}

// Последняя валидная точка трека: heatmap рисует путь до смерти юнита.
function cardUnitEndIndex(unit) {
    let end = unit.n - 1;
    if (unit.deathT != null) {
        const death = Math.floor((unit.deathT - unit.t0) * unit.hz);
        if (Number.isFinite(death)) end = Math.min(end, Math.max(0, death));
    }
    for (let i = end; i >= 0; i--) {
        const x = unit.px?.[i];
        const y = unit.py?.[i];
        if (Number.isFinite(x) && Number.isFinite(y)) return i;
    }
    return -1;
}

function drawCardRouteBadges(ctx, units, info, mapInfo) {
    // Отладочный выключатель: посмотреть heatmap без номерков.
    if (process.env.REPLAY_CARD_BADGES === '0') return;
    // На наземной миникарте пути авиации не отображаются, поэтому её
    // номерки там висели бы в пустом поле. Показываем только наземку.
    const showAir = mapInfo.cardHeatmap !== 'ground';
    // Сначала враги, потом свои — номерки союзников читаются поверх.
    const ordered = [...units].filter(unit => showAir || unit.domain !== 'air').sort((a, b) => {
        const aOwn = a.team === info.requestedTeam ? 1 : 0;
        const bOwn = b.team === info.requestedTeam ? 1 : 0;
        return aOwn - bOwn;
    });
    const radius = 10.5;
    const placed = [];

    for (const unit of ordered) {
        if (!(unit.num > 0)) continue;
        const index = cardUnitEndIndex(unit);
        if (index < 0) continue;
        const end = unitScreenPointAt(unit, index);
        if (!end) continue;

        // Не рисуем номерки, которые всё равно срежет край панели.
        const margin = 16;
        if (end.x < MAP_X + margin || end.x > MAP_X + MAP_AREA - margin) continue;
        if (end.y < margin || end.y > MAP_AREA - margin) continue;

        const pos = findBadgePosition(end, placed, radius);
        if (!pos) continue;
        placed.push(pos);

        const own = unit.team === info.requestedTeam;
        // Если номерок пришлось сдвинуть от конца маршрута — показываем
        // тонкую ножку, чтобы связь с маршрутом не терялась.
        if (Math.hypot(pos.x - end.x, pos.y - end.y) > 1.5) {
            ctx.save();
            ctx.strokeStyle = own ? 'rgba(87,242,135,0.55)' : 'rgba(237,66,69,0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(end.x, end.y);
            ctx.lineTo(pos.x, pos.y);
            ctx.stroke();
            ctx.restore();
        }

        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 7;
        ctx.shadowOffsetY = 2;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = own ? 'rgba(246,249,242,0.97)' : 'rgba(35,12,15,0.94)';
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
        ctx.lineWidth = 2;
        ctx.strokeStyle = own ? '#57F287' : '#ED4245';
        ctx.stroke();

        ctx.fillStyle = own ? '#12251a' : '#ffffff';
        ctx.font = font(10, true);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(unit.num), pos.x, pos.y + 0.5);
        ctx.restore();
    }
}

// Ищем свободное место для номерка рядом с концом маршрута, чтобы
// плотная группа игроков не превращалась в нечитаемое пятно.
function findBadgePosition(end, placed, radius) {
    const gap = 2.5;
    const inBounds = (p) =>
        p.x >= MAP_X + 16 && p.x <= MAP_X + MAP_AREA - 16
        && p.y >= 16 && p.y <= MAP_AREA - 16;
    const free = (p) =>
        inBounds(p) && placed.every(other =>
            Math.hypot(other.x - p.x, other.y - p.y) >= radius * 2 + gap);

    if (free(end)) return end;

    for (let ring = 1; ring <= 5; ring++) {
        const distance = ring * radius * 1.55;
        const steps = 8 + ring * 4;
        for (let i = 0; i < steps; i++) {
            const angle = (i / steps) * Math.PI * 2 + ring * 0.37;
            const candidate = {
                x: end.x + Math.cos(angle) * distance,
                y: end.y + Math.sin(angle) * distance,
            };
            if (free(candidate)) return candidate;
        }
    }
    return null;
}


function makeProjector(bounds) {
    const x0 = Number(bounds?.x0) || -32768;
    const z0 = Number(bounds?.z0) || -32768;
    const x1 = Number(bounds?.x1) || 32768;
    const z1 = Number(bounds?.z1) || 32768;
    const dx = x1 - x0 || 1;
    const dz = z1 - z0 || 1;
    return {
        x: (worldX) => ((Number(worldX) - x0) / dx) * MAP_AREA,
        y: (worldY) => ((z1 - Number(worldY)) / dz) * MAP_AREA,
    };
}

function unitScreenPointAt(unit, index) {
    if (!unit.px || !unit.py || index < 0 || index >= unit.n) return null;
    const x = unit.px[index];
    const y = unit.py[index];
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
}

function drawUnitTrail(ctx, unit, index, info) {
    if (index < 1) return;
    const isAir = unit.domain === 'air';
    const trailSec = isAir ? 10 : 60;
    const from = Math.max(0, index - Math.floor(trailSec * unit.hz));
    const samples = index - from + 1;
    if (samples < 3) return;
    const step = Math.max(1, Math.floor(samples / 64));
    const color = unit.color;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Полный маршрут: у авиации — бледный пунктир, у наземки — тонкая линия.
    {
        const fullStep = Math.max(1, Math.floor(unit.hz * (isAir ? 4 : 3)));
        ctx.strokeStyle = rgba(color, isAir ? 0.18 : 0.18);
        ctx.lineWidth = isAir ? 1.1 : 1.2;
        if (isAir) ctx.setLineDash([3, 7]);
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= index; i += fullStep) {
            const p = unitScreenPointAt(unit, i);
            if (!p) { started = false; continue; }
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
    }

    const drawRange = (startIdx, endIdx, style, width) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        let started = false;
        for (let i = startIdx; i <= endIdx; i += step) {
            const p = unitScreenPointAt(unit, i);
            if (!p) { started = false; continue; }
            if (!started) { ctx.moveTo(p.x, p.y); started = true; }
            else ctx.lineTo(p.x, p.y);
        }
        const last = unitScreenPointAt(unit, endIdx);
        if (last) ctx.lineTo(last.x, last.y);
        ctx.stroke();
    };

    const split = from + Math.floor(samples * 0.55);
    drawRange(from, split, rgba(color, isAir ? 0.32 : 0.34), isAir ? 1.3 : 1.6);
    drawRange(split, index, rgba(color, isAir ? 0.74 : 0.78), isAir ? 2.0 : 2.3);

    // Лёгкое свечение вокруг свежего хвоста.
    ctx.strokeStyle = rgba(color, isAir ? 0.16 : 0.14);
    ctx.lineWidth = isAir ? 4 : 4.5;
    ctx.stroke();

    ctx.restore();
}

function drawUnitMarker(ctx, unit, p, index, info) {
    const isAir = unit.domain === 'air';
    const color = unit.color;

    // Статичные орудия и укрепления — маленькие ромбы без подписей.
    if (!unit.moving) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = rgba(color, 0.75);
        ctx.strokeStyle = 'rgba(8,10,14,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -3.6);
        ctx.lineTo(3.6, 0);
        ctx.lineTo(0, 3.6);
        ctx.lineTo(-3.6, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
        return;
    }

    const hdg = unit.hdg?.[index];
    let angle = hdg == null || hdg === '' ? NaN : Number(hdg);
    if (!Number.isFinite(angle)) {
        // По направлению движения.
        const prev = unitPointAt(unit, Math.max(0, index - 2));
        const cur = unitPointAt(unit, index);
        if (prev && cur) {
            angle = Math.atan2(cur.x - prev.x, cur.y - prev.y) * 180 / Math.PI;
        } else {
            angle = 0;
        }
    }
    const radians = (angle - 90) * Math.PI / 180;
    const size = isAir ? 1.05 : 1.18;

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(radians);
    ctx.shadowColor = rgba(color, 0.9);
    ctx.shadowBlur = isAir ? 8 : 6;
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(8,10,14,0.92)';
    ctx.lineWidth = 1.25;

    ctx.beginPath();
    if (isAir) {
        // Силуэт самолёта.
        ctx.moveTo(0, -9 * size);
        ctx.lineTo(2.2, -3.5 * size);
        ctx.lineTo(10 * size, 1.5 * size);
        ctx.lineTo(10 * size, 3.5 * size);
        ctx.lineTo(2.2, 2.2 * size);
        ctx.lineTo(2.2, 7 * size);
        ctx.lineTo(0, 10 * size);
        ctx.lineTo(-2.2, 7 * size);
        ctx.lineTo(-2.2, 2.2 * size);
        ctx.lineTo(-10 * size, 3.5 * size);
        ctx.lineTo(-10 * size, 1.5 * size);
        ctx.lineTo(-2.2, -3.5 * size);
    } else {
        // Танк/наземная машина — стрелка-шеврон.
        ctx.moveTo(0, -7.5 * size);
        ctx.lineTo(5.6 * size, 6.5 * size);
        ctx.lineTo(0, 3.2 * size);
        ctx.lineTo(-5.6 * size, 6.5 * size);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Куда смотрит/едет техника: тонкий луч из носа и точка на конце.
    const noseY = isAir ? -9 * size : -7.5 * size;
    const rayY = isAir ? -18 * size : -16 * size;
    ctx.shadowBlur = 0;
    ctx.strokeStyle = rgba(color, 0.62);
    ctx.lineWidth = isAir ? 1.3 : 1.2;
    ctx.beginPath();
    ctx.moveTo(0, noseY);
    ctx.lineTo(0, rayY);
    ctx.stroke();

    if (!isAir) {
        // Для наземки — узкий сектор обзора, чтобы направление
        // читалось даже на светлой карте.
        ctx.fillStyle = rgba(color, 0.10);
        ctx.beginPath();
        ctx.moveTo(0, noseY);
        ctx.lineTo(-5.6 * size, rayY);
        ctx.lineTo(5.6 * size, rayY);
        ctx.closePath();
        ctx.fill();
    }

    ctx.fillStyle = rgba(color, 0.9);
    ctx.beginPath();
    ctx.arc(0, rayY, isAir ? 1.7 : 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Номер игрока.
    if (unit.num > 0) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = font(9, true);
        const label = String(unit.num);
        const w = ctx.measureText(label).width + 8;
        const y = p.y - (isAir ? 17 : 14);
        ctx.fillStyle = 'rgba(8,10,14,0.78)';
        roundRect(ctx, p.x - w / 2, y - 7, w, 14, 4);
        ctx.fill();
        ctx.strokeStyle = rgba(color, 0.55);
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(label, p.x, y + 0.5);
        ctx.restore();
    }

    // Высота для авиации — только если юнитов немного, чтобы не рябило.
    if (isAir && unit.z[index] != null && info.movingCount <= 30) {
        ctx.save();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = font(8, false);
        ctx.fillStyle = rgba(COLORS.text, 0.7);
        ctx.fillText(fmtNumber(unit.z[index]) + ' м', p.x + 10, p.y + 2);
        ctx.restore();
    }
}

function drawKillMarker(ctx, kill, point, battleT, speed = 1) {
    const age = battleT - kill.t;
    const p = point(kill.x, kill.y);
    const videoAge = age / Math.max(1, speed || 1);
    const recent = videoAge <= 4;
    const alpha = recent ? 1 : 0.35;

    ctx.save();
    ctx.translate(p.x, p.y);
    if (recent) {
        const pulse = 1 + Math.sin(videoAge * 7) * 0.18;
        ctx.strokeStyle = rgba(COLORS.kill, 0.65 * clamp(1 - videoAge / 4, 0, 1));
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 8 * pulse, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.strokeStyle = rgba(COLORS.kill, alpha);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-4, -4); ctx.lineTo(4, 4);
    ctx.moveTo(4, -4); ctx.lineTo(-4, 4);
    ctx.stroke();
    ctx.restore();
}

// Летящие снаряды. Окно анимации задаётся в секундах видео и
// переводится в боевое время через speed.
function drawProjectiles(ctx, projectiles, point, battleT, speed = 1) {
    if (!projectiles?.length) return;
    const factor = Math.max(1, speed || 1);

    for (const projectile of projectiles) {
        const lead = Math.max(0.05, projectile.flight) * factor;
        const t0 = projectile.hitT - lead;
        if (battleT < t0 || battleT >= projectile.hitT) continue;
        const k = clamp((battleT - t0) / lead, 0, 1);
        const from = point(projectile.from.x, projectile.from.y);
        const to = point(projectile.to.x, projectile.to.y);
        const x = from.x + (to.x - from.x) * k;
        const y = from.y + (to.y - from.y) * k;
        const tailK = Math.max(0, k - (projectile.kind === 'tracer' ? 0.14 : 0.20));
        const tx = from.x + (to.x - from.x) * tailK;
        const ty = from.y + (to.y - from.y) * tailK;

        const isTracer = projectile.kind === 'tracer';
        const isMissile = projectile.kind === 'missile';
        const color = projectile.color || COLORS.gold;
        const radius = isTracer ? 2.1 : (isMissile ? 2.9 : 2.7);

        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = isMissile
            ? 'rgba(203,213,225,0.48)'
            : rgba('#ffd166', isTracer ? 0.62 : 0.55);
        ctx.lineWidth = isMissile ? 3.2 : (isTracer ? 1.8 : 2.2);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.stroke();

        // Тёмный контур, чтобы пуля не растворялась на светлой карте.
        ctx.fillStyle = 'rgba(8,10,14,0.55)';
        ctx.beginPath();
        ctx.arc(x, y, radius + 1.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowColor = rgba('#ffd166', 0.95);
        ctx.shadowBlur = isTracer ? 7 : 10;
        ctx.fillStyle = isTracer ? '#ffe4a3' : '#ffd166';
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        if (!isTracer) {
            // Небольшая головка ракеты/бомбы, чтобы отличать от пули.
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, radius * 0.55, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}

function drawImpacts(ctx, projectiles, point, battleT, speed = 1) {
    if (!projectiles?.length) return;
    const factor = Math.max(1, speed || 1);
    const duration = IMPACT_SEC * factor;

    for (const projectile of projectiles) {
        const age = (battleT - projectile.hitT) / duration;
        if (age < 0 || age > 1) continue;
        const p = point(projectile.to.x, projectile.to.y);
        drawImpact(ctx, p.x, p.y, projectile.impact, age, projectile.big);
    }
}

function drawImpact(ctx, x, y, kind, t, big = false) {
    const fade = clamp(1 - t, 0, 1);
    ctx.save();
    ctx.translate(x, y);

    if (kind === 'explosion') {
        const radius = (big ? 5 : 3.5) + t * (big ? 15 : 10);
        ctx.globalAlpha = fade;
        ctx.fillStyle = '#ffd166';
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0.5, (big ? 3.2 : 2.2) * fade), 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = rgba('#fb923c', 0.85 * fade);
        ctx.lineWidth = big ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = rgba('#fde68a', 0.8 * fade);
        ctx.lineWidth = big ? 1.8 : 1.4;
        ctx.beginPath();
        const rays = big ? 8 : 6;
        for (let i = 0; i < rays; i++) {
            const a = (i / rays) * Math.PI * 2 + t * 0.6;
            const r0 = radius * 0.55;
            const r1 = radius * (1.05 + 0.15 * Math.sin(i * 2.1));
            ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
            ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        }
        ctx.stroke();
    } else if (kind === 'ricochet') {
        const len = 4 + t * 7;
        ctx.globalAlpha = fade;
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-len * 0.45, len * 0.35);
        ctx.lineTo(len * 0.55, -len * 0.35);
        ctx.stroke();

        ctx.fillStyle = '#fde68a';
        ctx.beginPath();
        ctx.arc(len * 0.55, -len * 0.35, 1.6 * (1 - t * 0.5), 0, Math.PI * 2);
        ctx.fill();
    } else {
        // Попадание: маленькая четырёхлучевая звезда.
        const radius = 3 + t * 7;
        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            ctx.moveTo(Math.cos(a) * radius * 0.25, Math.sin(a) * radius * 0.25);
            ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
        }
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(0.4, 2 * fade), 0, Math.PI * 2);
        ctx.fill();
    }

    ctx.restore();
}

function drawCompass(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(8,10,14,0.66)';
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = COLORS.text;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(5, 2);
    ctx.lineTo(0, -1);
    ctx.lineTo(-5, 2);
    ctx.closePath();
    ctx.fill();

    ctx.font = font(8, true);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText('N', 0, 12);
    ctx.restore();
}

function drawScaleBar(ctx, bounds, x, y) {
    const worldWidth = Math.max(1, Number(bounds?.x1) - Number(bounds?.x0));
    const metersPerPixel = worldWidth / MAP_AREA;
    const candidates = [500, 1000, 2000, 5000, 10000, 20000, 50000];
    let meters = candidates[0];
    for (const value of candidates) {
        if (value / metersPerPixel <= 150) meters = value;
    }
    const width = meters / metersPerPixel;

    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + width, y);
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y + 5);
    ctx.moveTo(x + width, y - 5);
    ctx.lineTo(x + width, y + 5);
    ctx.stroke();

    ctx.font = font(9, true);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.fillText(meters >= 1000 ? (meters / 1000) + ' км' : meters + ' м', x, y - 7);
    ctx.restore();
}

function drawSidebar(ctx, { info, units, kills, battleT, battleStart, battleEnd, speed, progress }) {
    const x = SIDEBAR_X;
    const w = SIDEBAR_W;
    const pad = SIDEBAR_PAD;

    // Фон.
    const bg = ctx.createLinearGradient(x, 0, x + w, HEIGHT);
    bg.addColorStop(0, '#171a20');
    bg.addColorStop(1, '#0f1116');
    ctx.fillStyle = bg;
    ctx.fillRect(x, 0, w, HEIGHT);

    // Цветной акцент сверху.
    const accent = ctx.createLinearGradient(x, 0, x + w, 0);
    accent.addColorStop(0, COLORS.ally);
    accent.addColorStop(0.5, rgba(COLORS.ally, 0.12));
    accent.addColorStop(0.5, rgba(COLORS.enemy, 0.12));
    accent.addColorStop(1, COLORS.enemy);
    ctx.fillStyle = accent;
    ctx.fillRect(x, 0, w, 3);

    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, HEIGHT);
    ctx.stroke();

    // Заголовок.
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = font(10, true);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('WAR THUNDER  ·  ПОВТОР БОЯ', x + pad, 26);

    ctx.font = font(24, true);
    ctx.fillStyle = COLORS.text;
    const title = info.winnerTag + '  vs  ' + info.loserTag;
    ctx.fillText(fitText(ctx, title, w - pad * 2), x + pad, 54);

    ctx.font = font(12, false);
    ctx.fillStyle = COLORS.textMuted;
    ctx.fillText(fitText(ctx, info.mapName, w - pad * 2 - 80), x + pad, 78);

    // Режим — справа.
    ctx.textAlign = 'right';
    ctx.font = font(9, true);
    ctx.fillStyle = rgba(COLORS.ally, 0.9);
    const modeLabel = info.mode === 'ground' ? 'НАЗЕМКА' : 'АВИАЦИЯ';
    ctx.fillText(modeLabel, x + w - pad, 78);

    // Таймер.
    ctx.textAlign = 'left';
    ctx.font = font(9, true);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('БОЕВОЕ ВРЕМЯ', x + pad, 116);

    const elapsed = Math.max(0, battleT - battleStart);
    const elapsedText = formatTime(elapsed);
    ctx.font = font(48, true);
    ctx.fillStyle = COLORS.text;
    ctx.fillText(elapsedText, x + pad, 158);
    const elapsedWidth = ctx.measureText(elapsedText).width;

    ctx.font = font(12, true);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('/ ' + formatTime(battleEnd - battleStart), x + pad + elapsedWidth + 12, 168);

    // Плашка скорости.
    ctx.fillStyle = rgba(COLORS.ally, 0.12);
    roundRect(ctx, x + w - pad - 58, 132, 58, 26, 8);
    ctx.fill();
    ctx.strokeStyle = rgba(COLORS.ally, 0.35);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = font(12, true);
    ctx.fillStyle = COLORS.ally;
    ctx.fillText('×' + (Number.isInteger(speed) ? speed : speed.toFixed(1)), x + w - pad - 29, 145.5);

    // Полоса прогресса.
    const barX = x + pad;
    const barW = w - pad * 2;
    const barY = 190;
    ctx.fillStyle = '#262b34';
    roundRect(ctx, barX, barY, barW, 4, 2);
    ctx.fill();
    ctx.fillStyle = COLORS.ally;
    roundRect(ctx, barX, barY, Math.max(2, barW * clamp(progress, 0, 1)), 4, 2);
    ctx.fill();

    // Разделитель.
    ctx.strokeStyle = COLORS.line;
    ctx.beginPath();
    ctx.moveTo(x + pad, 214);
    ctx.lineTo(x + w - pad, 214);
    ctx.stroke();

    // Хроника боя.
    ctx.textAlign = 'left';
    ctx.font = font(10, true);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('ХРОНИКА БОЯ', x + pad, 234);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(String(kills.filter(k => k.inMode && k.t <= battleT).length) + ' СОБЫТИЙ', x + w - pad, 234);

    const recent = kills
        .filter(k => k.inMode && k.t <= battleT)
        .slice(-5)
        .reverse();

    if (!recent.length) {
        ctx.textAlign = 'left';
        ctx.font = font(11, false);
        ctx.fillStyle = COLORS.textDim;
        ctx.fillText('Бой только начался…', x + pad, 270);
    } else {
        let y = 258;
        for (const kill of recent) {
            drawKillFeedRow(ctx, kill, x + pad, y, w - pad * 2);
            y += 28;
        }
    }

    // Разделитель.
    ctx.strokeStyle = COLORS.line;
    ctx.beginPath();
    ctx.moveTo(x + pad, 382);
    ctx.lineTo(x + w - pad, 382);
    ctx.stroke();

    // Состав.
    ctx.textAlign = 'left';
    ctx.font = font(10, true);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText('БОЕВОЙ СОСТАВ', x + pad, 402);

    const teams = [
        {
            tag: info.requestedTag,
            color: COLORS.ally,
            players: info.requestedTeam === info.winningTeam ? info.rosterWinners : info.rosterLosers,
        },
        {
            tag: info.enemyTag,
            color: COLORS.enemy,
            players: info.requestedTeam === info.winningTeam ? info.rosterLosers : info.rosterWinners,
        },
    ];

    let teamY = 424;
    for (const team of teams) {
        drawRosterTeam(ctx, team, x + pad, teamY, w - pad * 2);
        teamY += 132;
    }

    // Нижняя подпись.
    ctx.textAlign = 'left';
    ctx.font = font(9, false);
    ctx.fillStyle = '#3f4652';
    ctx.fillText('Haki  ·  ' + String(info.game?.sessionId || '').slice(-10), x + pad, HEIGHT - 12);
}

function drawKillFeedRow(ctx, kill, x, y, width) {
    ctx.save();
    ctx.textBaseline = 'middle';

    // Время.
    ctx.textAlign = 'left';
    ctx.font = font(10, true);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(formatTime(kill.t), x, y + 7);

    // Метка команды.
    ctx.fillStyle = rgba(kill.actorColor, 0.85);
    ctx.beginPath();
    ctx.arc(x + 42, y + 7, 3, 0, Math.PI * 2);
    ctx.fill();

    // Имена.
    let nameX = x + 52;
    ctx.font = font(11, true);
    ctx.fillStyle = kill.actorColor;
    const actor = fitText(ctx, kill.actor || '—', 126);
    ctx.fillText(actor, nameX, y + 5);
    nameX += ctx.measureText(actor).width + 6;

    ctx.fillStyle = COLORS.textDim;
    ctx.font = font(10, true);
    ctx.fillText('→', nameX, y + 5);
    nameX += 14;

    ctx.font = font(11, true);
    ctx.fillStyle = kill.targetColor;
    const target = fitText(ctx, kill.target || '—', Math.max(40, x + width - nameX));
    ctx.fillText(target, nameX, y + 5);

    // Оружие.
    ctx.font = font(8.5, false);
    ctx.fillStyle = COLORS.textDim;
    const weapon = String(kill.weapon || kill.targetVehicle || '').trim();
    if (weapon) ctx.fillText(fitText(ctx, weapon, width), x + 52, y + 18);

    ctx.restore();
}

function drawRosterTeam(ctx, team, x, y, width) {
    ctx.save();
    ctx.textBaseline = 'middle';

    // Заголовок команды.
    ctx.textAlign = 'left';
    ctx.font = font(11, true);
    ctx.fillStyle = team.color;
    ctx.fillText(team.tag, x, y);

    ctx.textAlign = 'right';
    ctx.font = font(9, true);
    ctx.fillStyle = COLORS.textDim;
    ctx.fillText(team.players.length + ' ИГРОКОВ', x + width, y);

    const maxRows = 7;
    let rowY = y + 16;
    for (let i = 0; i < Math.min(maxRows, team.players.length); i++) {
        const player = team.players[i];
        drawRosterRow(ctx, player, x, rowY, width, team.color);
        rowY += 14;
    }
    if (team.players.length > maxRows) {
        ctx.textAlign = 'left';
        ctx.font = font(9, true);
        ctx.fillStyle = COLORS.textDim;
        ctx.fillText('+' + (team.players.length - maxRows) + ' ещё', x + 24, rowY - 2);
    }
    ctx.restore();
}

function drawRosterRow(ctx, player, x, y, width, color) {
    ctx.save();
    ctx.textBaseline = 'middle';

    // Номер.
    ctx.fillStyle = rgba(color, 0.18);
    roundRect(ctx, x, y - 6, 14, 13, 3);
    ctx.fill();
    ctx.strokeStyle = rgba(color, 0.38);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = font(8, true);
    ctx.fillStyle = color;
    ctx.fillText(String(player.num), x + 7, y + 0.5);

    // Имя.
    ctx.textAlign = 'left';
    ctx.font = font(10.5, true);
    ctx.fillStyle = '#e2e8f0';
    const name = fitText(ctx, player.name, Math.max(50, width - 150));
    ctx.fillText(name, x + 21, y);

    // Техника.
    ctx.textAlign = 'right';
    ctx.font = font(9, false);
    ctx.fillStyle = COLORS.textMuted;
    const vehicle = fitText(ctx, player.vehicle || '—', 120);
    ctx.fillText(vehicle, x + width - 24, y);

    // Убийства.
    if (player.kills > 0) {
        ctx.font = font(9, true);
        ctx.fillStyle = COLORS.gold;
        ctx.fillText(String(player.kills), x + width, y);
    }

    ctx.restore();
}

// ------------------------------------------------------------------
// Вспомогательная отрисовка изображений.
// ------------------------------------------------------------------
function drawImageCover(ctx, img, x, y, w, h, alpha = 1, filter = '') {
    const iw = img.width || img.naturalWidth || 0;
    const ih = img.height || img.naturalHeight || 0;
    if (!iw || !ih) return;
    const scale = Math.max(w / iw, h / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (filter) {
        try { ctx.filter = filter; } catch { /* filter не поддерживается */ }
    }
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
}
