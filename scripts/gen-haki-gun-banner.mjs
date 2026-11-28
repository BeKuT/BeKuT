// Баннер Haki: девушка с оружием, направленным вправо, 2560×1440.
// Текст только "Haki / Боевой Ассистент". Аватар сервера 85 squadron — в шевроне.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('assets/brand');
const SRC = path.join(ROOT, '_haki-gun-hq.png');
const ICON = path.join(ROOT, '_85squadron-icon.png');
const W = 2560;
const H = 1440;

const C = {
    text: '#f4f8f5',
    green: '#52e39a',
    gold: '#ffc45c',
    red: '#ff4d57',
};

function linear(ctx, x0, y0, x1, y1, stops) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (const [p, c] of stops) g.addColorStop(p, c);
    return g;
}

function radial(ctx, x, y, r0, r1, stops) {
    const g = ctx.createRadialGradient(x, y, r0, x, y, r1);
    for (const [p, c] of stops) g.addColorStop(p, c);
    return g;
}

function spacedText(ctx, text, x, y, spacing, align = 'left') {
    const chars = [...String(text)];
    const widths = chars.map(ch => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
    let cur = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
    ctx.textAlign = 'left';
    for (let i = 0; i < chars.length; i++) {
        ctx.fillText(chars[i], cur, y);
        cur += widths[i] + spacing;
    }
    return total;
}

function fitFont(ctx, text, weight, family, size, maxWidth) {
    let s = size;
    do {
        ctx.font = `${weight} ${Math.round(s)}px ${family}`;
        if (ctx.measureText(text).width <= maxWidth) break;
        s -= 2;
    } while (s > 20);
    return s;
}

function grain(ctx, w, h, alpha = 0.04) {
    const tile = createCanvas(180, 120);
    const tctx = tile.getContext('2d');
    const idata = tctx.createImageData(180, 120);
    let seed = 851985;
    const rand = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    for (let i = 0; i < idata.data.length; i += 4) {
        const v = Math.round(rand() * 255);
        idata.data[i] = v;
        idata.data[i + 1] = v;
        idata.data[i + 2] = v;
        idata.data[i + 3] = 255;
    }
    tctx.putImageData(idata, 0, 0);
    const pattern = ctx.createPattern(tile, 'repeat');
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
}

function drawCover(ctx, img, x, y, w, h) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    ctx.restore();
}

function drawBadge(ctx, icon) {
    const cx = 2260;
    const cy = 230;
    const r = 112;

    // Тень.
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 44;
    ctx.fillStyle = 'rgba(4,8,7,0.92)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Сам аватар сервера.
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    const scale = Math.max((r * 2) / icon.width, (r * 2) / icon.height);
    ctx.drawImage(icon, cx - (icon.width * scale) / 2, cy - (icon.height * scale) / 2, icon.width * scale, icon.height * scale);
    ctx.restore();

    // Кольца.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,196,92,0.95)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(82,227,154,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r + 22, 0, Math.PI * 2);
    ctx.stroke();

    // Шеврон под аватаром.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255,196,92,0.96)';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.moveTo(cx - 122, cy + r + 88);
    ctx.lineTo(cx, cy + r + 30);
    ctx.lineTo(cx + 122, cy + r + 88);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(82,227,154,0.9)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx - 78, cy + r + 104);
    ctx.lineTo(cx, cy + r + 66);
    ctx.lineTo(cx + 78, cy + r + 104);
    ctx.stroke();
    ctx.restore();
}

function draw() {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d', { alpha: true });

    // --- фон -------------------------------------------------------
    const bg = loadImageSync();
    drawCover(ctx, bg, -60, 0, 2680, H);
    // Композиция уже 2560 после кропа 60 px с каждой стороны.
    // Перерисовываем ровно в кадр, чтобы не было лишней ширины.
    ctx.clearRect(0, 0, W, H);
    drawCover(ctx, bg, -60, 0, 2680, H);

    // Цветокор: холодный фон + зелёный/золотой свет.
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = linear(ctx, 0, 0, W, H, [
        [0, 'rgba(20,120,80,0.30)'],
        [0.42, 'rgba(0,0,0,0)'],
        [0.78, 'rgba(255,150,70,0.10)'],
        [1, 'rgba(255,100,45,0.20)'],
    ]);
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Световые пятна.
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = radial(ctx, 2240, 620, 60, 820, [
        [0, 'rgba(255,150,80,0.14)'],
        [1, 'rgba(0,0,0,0)'],
    ]);
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = radial(ctx, 120, 860, 40, 720, [
        [0, 'rgba(82,227,154,0.12)'],
        [1, 'rgba(0,0,0,0)'],
    ]);
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Затемнение слева под текст.
    ctx.fillStyle = linear(ctx, 0, 0, 1180, 0, [
        [0, 'rgba(3,7,6,0.92)'],
        [0.34, 'rgba(3,7,6,0.72)'],
        [0.68, 'rgba(3,7,6,0.32)'],
        [1, 'rgba(3,7,6,0)'],
    ]);
    ctx.fillRect(0, 0, 1180, H);

    // Верхняя тень под бейдж.
    ctx.fillStyle = radial(ctx, 2260, 160, 60, 520, [
        [0, 'rgba(3,7,6,0.72)'],
        [1, 'rgba(3,7,6,0)'],
    ]);
    ctx.fillRect(0, 0, W, 700);

    // Лёгкая тактическая сетка.
    ctx.save();
    ctx.globalAlpha = 0.035;
    ctx.strokeStyle = C.green;
    ctx.lineWidth = 1;
    for (let x = 0; x <= W; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, H);
        ctx.stroke();
    }
    for (let y = 0; y <= H; y += 64) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
    }
    ctx.restore();

    // Диагональный акцент справа.
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.moveTo(W - 150, 0);
    ctx.lineTo(W - 108, 0);
    ctx.lineTo(W - 260, H);
    ctx.lineTo(W - 302, H);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.14;
    ctx.fillStyle = C.gold;
    ctx.beginPath();
    ctx.moveTo(W - 72, 0);
    ctx.lineTo(W - 62, 0);
    ctx.lineTo(W - 214, H);
    ctx.lineTo(W - 224, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Виньетка.
    ctx.fillStyle = radial(ctx, W * 0.52, H * 0.46, 480, 1750, [
        [0, 'rgba(0,0,0,0)'],
        [0.72, 'rgba(0,0,0,0.10)'],
        [1, 'rgba(0,0,0,0.72)'],
    ]);
    ctx.fillRect(0, 0, W, H);

    // --- текст -----------------------------------------------------
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 34;

    // Верхняя зелёная засечка.
    ctx.fillStyle = C.green;
    ctx.fillRect(118, 162, 92, 7);

    // Haki.
    const hakiSize = fitFont(ctx, 'Haki', 900, 'Impact, "Arial Black", sans-serif', 360, 780);
    ctx.fillStyle = linear(ctx, 110, 220, 900, 560, [
        [0, '#ffffff'],
        [0.48, '#f8fff9'],
        [0.82, '#ffe7b8'],
        [1, '#ffc45c'],
    ]);
    ctx.font = `900 ${hakiSize}px Impact, "Arial Black", sans-serif`;
    ctx.fillText('Haki', 110, 520);

    // Линия.
    ctx.fillStyle = C.gold;
    ctx.fillRect(120, 562, 280, 8);
    ctx.fillStyle = C.red;
    ctx.fillRect(414, 562, 96, 8);
    ctx.fillStyle = C.green;
    ctx.fillRect(524, 562, 38, 8);

    // Подзаголовок.
    const sub = 'Боевой Ассистент';
    const subSize = fitFont(ctx, sub, 700, 'Bahnschrift, "Segoe UI", Arial, sans-serif', 67, 830);
    ctx.fillStyle = C.text;
    ctx.font = `700 ${subSize}px Bahnschrift, "Segoe UI", Arial, sans-serif`;
    spacedText(ctx, sub, 122, 646, 2.2);

    ctx.shadowBlur = 0;
    ctx.restore();

    // --- аватар сервера в шевроне ---------------------------------
    drawBadge(ctx, loadImageSyncIcon());

    // --- рамка -----------------------------------------------------
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 34, W - 68, H - 68);
    ctx.strokeStyle = 'rgba(82,227,154,0.30)';
    ctx.lineWidth = 1;
    ctx.strokeRect(48, 48, W - 96, H - 96);

    // Уголки.
    ctx.strokeStyle = 'rgba(255,255,255,0.50)';
    ctx.lineWidth = 4;
    const inset = 34;
    const len = 76;
    ctx.beginPath();
    ctx.moveTo(inset, inset + len); ctx.lineTo(inset, inset); ctx.lineTo(inset + len, inset);
    ctx.moveTo(W - inset - len, inset); ctx.lineTo(W - inset, inset); ctx.lineTo(W - inset, inset + len);
    ctx.moveTo(inset, H - inset - len); ctx.lineTo(inset, H - inset); ctx.lineTo(inset + len, H - inset);
    ctx.moveTo(W - inset - len, H - inset); ctx.lineTo(W - inset, H - inset); ctx.lineTo(W - inset, H - inset - len);
    ctx.stroke();
    ctx.restore();

    grain(ctx, W, H, 0.04);
    return canvas;
}

// Кэш изображений.
let bgCache = null;
let iconCache = null;
function loadImageSync() { return bgCache; }
function loadImageSyncIcon() { return iconCache; }

const bg = await loadImage(SRC);
bgCache = bg;
iconCache = await loadImage(ICON);
console.log('Фон:', bg.width + 'x' + bg.height, '| аватар сервера:', iconCache.width + 'x' + iconCache.height);

const banner = draw();
const png = banner.encodeSync('png');
const jpg = banner.encodeSync('jpeg', 93);
fs.writeFileSync(path.join(ROOT, 'haki-banner-85squadron-2560x1440.png'), png);
fs.writeFileSync(path.join(ROOT, 'haki-banner-85squadron-2560x1440.jpg'), jpg);

const small = createCanvas(960, 540);
const sctx = small.getContext('2d');
sctx.imageSmoothingEnabled = true;
sctx.imageSmoothingQuality = 'high';
sctx.drawImage(banner, 0, 0, 960, 540);
fs.writeFileSync(path.join(ROOT, 'haki-banner-85squadron-960x540.jpg'), small.encodeSync('jpeg', 94));

console.log('png', (png.length / 1024 / 1024).toFixed(2) + ' MB');
console.log('jpg', (jpg.length / 1024 / 1024).toFixed(2) + ' MB');
