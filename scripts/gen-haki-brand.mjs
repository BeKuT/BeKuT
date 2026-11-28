// Haki — аватар и баннер в 2K.
// Портрет: This Waifu Does Not Exist (CC0), исходник assets/brand/_candidates/58000.jpg.
// Всё остальное — векторная графика, поэтому текст и техника остаются резкими.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('assets/brand');
const SRC = path.join(ROOT, '_candidates', '58000.jpg');
fs.mkdirSync(ROOT, { recursive: true });

const W = 2560;
const H = 1440;
const S = 2048;

const C = {
    ink: '#070a0e',
    panel: '#0c1117',
    text: '#f4f7f5',
    dim: 'rgba(226,235,230,0.62)',
    green: '#59e391',
    greenDeep: '#0f6b45',
    gold: '#ffc45c',
    orange: '#ff7a3d',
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

function ellipse(ctx, x, y, rx, ry, fill) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
}

function glow(ctx, x, y, r, color, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = radial(ctx, x, y, 0, r, [
        [0, color],
        [0.55, color.replace(/[\d.]+\)$/, '0.35)')],
        [1, 'rgba(0,0,0,0)'],
    ]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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

// ------------------------------------------------------------------
// Портрет: вырезаем белый фон, сохраняя светлые волосы.
// ------------------------------------------------------------------
function cutoutPortrait(img) {
    const raw = createCanvas(img.width, img.height);
    const rawCtx = raw.getContext('2d');
    rawCtx.drawImage(img, 0, 0);
    const rawData = rawCtx.getImageData(0, 0, img.width, img.height).data;

    const isDarkColumn = (x) => {
        for (let y = 0; y < img.height; y += 8) {
            const i = (y * img.width + x) * 4;
            if (rawData[i] > 18 || rawData[i + 1] > 18 || rawData[i + 2] > 18) return false;
        }
        return true;
    };
    let left = 0;
    let right = img.width - 1;
    while (left < right && isDarkColumn(left)) left++;
    while (right > left && isDarkColumn(right)) right--;

    const w = right - left + 1;
    const h = img.height;
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d', { alpha: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, left, 0, w, h, 0, 0, w, h);
    const idata = ctx.getImageData(0, 0, w, h);
    const d = idata.data;
    const seen = new Uint8Array(w * h);
    const stack = [];

    const isBg = (i) => {
        const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
        return r > 249 && g > 249 && b > 249;
    };
    for (let x = 0; x < w; x++) {
        stack.push(x, (h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
        stack.push(y * w, y * w + w - 1);
    }
    while (stack.length) {
        const i = stack.pop();
        if (seen[i]) continue;
        seen[i] = 1;
        if (!isBg(i)) continue;
        d[i * 4 + 3] = 0;
        const x = i % w;
        const y = (i / w) | 0;
        if (x > 0) stack.push(i - 1);
        if (x < w - 1) stack.push(i + 1);
        if (y > 0) stack.push(i - w);
        if (y < h - 1) stack.push(i + w);
    }
    // Антиалиасинговая кромка от старого белого фона.
    for (let i = 0; i < w * h; i++) {
        if (d[i * 4 + 3] === 0) continue;
        const bright = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
        if (bright > 236) {
            d[i * 4 + 3] = Math.max(0, Math.round(d[i * 4 + 3] * (255 - bright) / 19));
        }
    }
    ctx.putImageData(idata, 0, 0);
    return canvas;
}

// ------------------------------------------------------------------
// Атмосфера: небо, дым, искры, топография, радар.
// ------------------------------------------------------------------
function drawSky(ctx, w, h, sunX, sunY) {
    ctx.fillStyle = linear(ctx, 0, 0, 0, h, [
        [0, '#05070b'],
        [0.22, '#10121c'],
        [0.45, '#35151b'],
        [0.64, '#7d271f'],
        [0.78, '#d35a2c'],
        [0.88, '#7a2a20'],
        [1, '#09070a'],
    ]);
    ctx.fillRect(0, 0, w, h);

    // Солнце и его свет.
    glow(ctx, sunX, sunY, 520, 'rgba(255,150,70,0.55)', 0.9);
    glow(ctx, sunX, sunY, 220, 'rgba(255,210,140,0.65)', 0.9);
    ellipse(ctx, sunX, sunY, 104, 104, '#ffd79a');
    ellipse(ctx, sunX, sunY, 82, 82, '#ffedc8');

    // Перистые облака.
    for (let i = 0; i < 18; i++) {
        const y = 150 + i * 31;
        const x = ((i * 307 + 170) % (w + 700)) - 350;
        ctx.save();
        ctx.globalAlpha = 0.045 + (i % 4) * 0.018;
        ctx.fillStyle = i % 2 ? '#ffd0a0' : '#ff9a70';
        ctx.beginPath();
        ctx.ellipse(x, y, 260 + (i % 5) * 80, 8 + (i % 3) * 4, -0.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // Дальние холмы.
    ctx.fillStyle = '#170a0d';
    ctx.beginPath();
    ctx.moveTo(0, h * 0.72);
    ctx.bezierCurveTo(w * 0.18, h * 0.63, w * 0.34, h * 0.75, w * 0.52, h * 0.68);
    ctx.bezierCurveTo(w * 0.7, h * 0.61, w * 0.86, h * 0.73, w, h * 0.66);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fill();

    // Земля.
    ctx.fillStyle = linear(ctx, 0, h * 0.76, 0, h, [
        [0, '#1a0b0c'],
        [0.45, '#10070a'],
        [1, '#050305'],
    ]);
    ctx.fillRect(0, h * 0.76, w, h * 0.24);

    // Пыльная дымка у горизонта.
    ctx.fillStyle = linear(ctx, 0, h * 0.62, 0, h * 0.9, [
        [0, 'rgba(255,120,65,0)'],
        [0.5, 'rgba(255,105,55,0.12)'],
        [1, 'rgba(255,80,40,0)'],
    ]);
    ctx.fillRect(0, h * 0.62, w, h * 0.28);
}

function drawTopography(ctx, w, h) {
    ctx.save();
    ctx.globalAlpha = 0.13;
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = 1.1;
    for (let layer = 0; layer < 9; layer++) {
        const baseY = h * 0.54 + layer * 54;
        ctx.beginPath();
        for (let x = -40; x <= w + 40; x += 24) {
            const y = baseY
                + Math.sin(x * 0.005 + layer * 0.8) * (22 + layer * 3)
                + Math.sin(x * 0.013 + layer * 1.7) * 8;
            if (x === -40) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();
    }
    ctx.restore();
}

function drawRadar(ctx, x, y, r, color, alpha = 0.16) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.arc(x, y, (r / 4) * i, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
    for (let i = 0; i < 36; i++) {
        const a = (i / 36) * Math.PI * 2;
        const r0 = r * (i % 3 === 0 ? 0.92 : 0.965);
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.stroke();
    }
    ctx.restore();
}

function drawSmoke(ctx, x, y, scale = 1, alpha = 0.4) {
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 7; i++) {
        const yy = y - i * 42 * scale;
        const rr = (54 + i * 19) * scale;
        ctx.fillStyle = radial(ctx, x, yy, 0, rr, [
            [0, 'rgba(28,18,18,0.9)'],
            [0.5, 'rgba(18,12,13,0.5)'],
            [1, 'rgba(10,8,9,0)'],
        ]);
        ctx.beginPath();
        ctx.arc(x + Math.sin(i * 1.7) * 20 * scale, yy, rr, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function drawEmbers(ctx, w, h, count = 90) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
        const x = (i * 983 + 271) % w;
        const y = h * 0.32 + ((i * 577 + 131) % Math.floor(h * 0.62));
        const r = 1 + (i % 4) * 0.7;
        const a = 0.12 + (i % 5) * 0.05;
        ctx.fillStyle = `rgba(255,${150 + (i % 4) * 16},${70 + (i % 3) * 18},${a})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function drawGrain(ctx, w, h, alpha = 0.055) {
    const tile = createCanvas(220, 140);
    const tctx = tile.getContext('2d');
    const idata = tctx.createImageData(220, 140);
    let seed = 1337;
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

// ------------------------------------------------------------------
// Техника: танк и пара истребителей.
// ------------------------------------------------------------------
function drawTank(ctx, cx, cy, scale) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    // Тень / пыль под гусеницами.
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = radial(ctx, 0, 38, 10, 330, [
        [0, 'rgba(0,0,0,0.85)'],
        [1, 'rgba(0,0,0,0)'],
    ]);
    ctx.beginPath();
    ctx.ellipse(0, 44, 330, 46, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Гусеницы.
    ctx.fillStyle = '#080507';
    ctx.beginPath();
    ctx.roundRect(-270, 0, 540, 88, 38);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,150,90,0.32)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-270, 0, 540, 88, 38);
    ctx.stroke();

    // Траки.
    ctx.strokeStyle = 'rgba(255,170,105,0.20)';
    ctx.lineWidth = 2;
    for (let x = -238; x <= 238; x += 34) {
        ctx.beginPath();
        ctx.moveTo(x, 4);
        ctx.lineTo(x + 10, 84);
        ctx.stroke();
    }

    // Катки.
    for (let i = -215; i <= 215; i += 43) {
        ellipse(ctx, i, 43, 17, 17, '#201014');
        ellipse(ctx, i, 43, 7, 7, '#5b2d24');
        ellipse(ctx, i, 43, 2.5, 2.5, '#d58a58');
    }

    // Корпус.
    ctx.fillStyle = '#0d070a';
    ctx.beginPath();
    ctx.moveTo(-246, -8);
    ctx.lineTo(-210, -62);
    ctx.lineTo(116, -62);
    ctx.lineTo(236, -14);
    ctx.lineTo(236, 8);
    ctx.lineTo(-246, 8);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,175,105,0.48)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-210, -62);
    ctx.lineTo(116, -62);
    ctx.lineTo(236, -14);
    ctx.stroke();

    // Бронированные борта.
    ctx.fillStyle = '#160c10';
    ctx.beginPath();
    ctx.moveTo(-238, -14);
    ctx.lineTo(-199, -54);
    ctx.lineTo(92, -54);
    ctx.lineTo(206, -18);
    ctx.lineTo(206, -6);
    ctx.lineTo(-238, -6);
    ctx.closePath();
    ctx.fill();

    // Башня.
    ctx.fillStyle = '#0b0609';
    ctx.beginPath();
    ctx.moveTo(-104, -68);
    ctx.lineTo(-76, -124);
    ctx.lineTo(74, -124);
    ctx.lineTo(118, -82);
    ctx.lineTo(98, -62);
    ctx.lineTo(-92, -62);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,185,115,0.56)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-76, -124);
    ctx.lineTo(74, -124);
    ctx.lineTo(118, -82);
    ctx.stroke();

    // Реактивная броня на щеках башни.
    ctx.fillStyle = '#241217';
    for (let i = 0; i < 3; i++) {
        ctx.fillRect(-62 + i * 42, -119, 34, 17);
    }
    ctx.strokeStyle = 'rgba(255,170,105,0.25)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
        ctx.strokeRect(-62 + i * 42, -119, 34, 17);
    }

    // Маска орудия и ствол.
    ctx.fillStyle = '#0a0508';
    ctx.beginPath();
    ctx.roundRect(76, -104, 54, 44, 12);
    ctx.fill();
    ctx.fillRect(112, -98, 236, 16);
    ctx.fillRect(334, -103, 22, 26);
    ctx.strokeStyle = 'rgba(255,180,110,0.42)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(114, -96);
    ctx.lineTo(348, -96);
    ctx.stroke();

    // Командирская башенка, люк, пулемёт.
    ctx.fillStyle = '#0d070a';
    ctx.beginPath();
    ctx.arc(-24, -129, 27, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,180,110,0.36)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ellipse(ctx, -24, -136, 15, 7, '#1d1014');
    ctx.fillStyle = '#0d070a';
    ctx.fillRect(-102, -150, 7, 28);
    ctx.fillRect(40, -150, 7, 28);

    // Антенна и флаг.
    ctx.strokeStyle = '#0b0609';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-70, -124);
    ctx.lineTo(-92, -216);
    ctx.stroke();
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.moveTo(-91, -214);
    ctx.lineTo(-42, -198);
    ctx.lineTo(-86, -180);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(7,10,14,0.35)';
    ctx.beginPath();
    ctx.moveTo(-89, -208);
    ctx.lineTo(-60, -198);
    ctx.lineTo(-88, -192);
    ctx.closePath();
    ctx.fill();

    // Блики на броне.
    ctx.strokeStyle = 'rgba(255,220,170,0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-198, -56);
    ctx.lineTo(110, -56);
    ctx.stroke();

    ctx.restore();
}

function drawJet(ctx, x, y, scale, flip = false) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(flip ? -scale : scale, scale);
    ctx.fillStyle = 'rgba(10,8,10,0.9)';
    ctx.beginPath();
    ctx.moveTo(0, -17);
    ctx.lineTo(5, -4);
    ctx.lineTo(34, 7);
    ctx.lineTo(34, 11);
    ctx.lineTo(6, 6);
    ctx.lineTo(5, 18);
    ctx.lineTo(-5, 18);
    ctx.lineTo(-6, 6);
    ctx.lineTo(-34, 11);
    ctx.lineTo(-34, 7);
    ctx.lineTo(-5, -4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,140,80,0.8)';
    ctx.beginPath();
    ctx.moveTo(-3, 18);
    ctx.lineTo(0, 28);
    ctx.lineTo(3, 18);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function drawDust(ctx, x, y, w, h, alpha = 0.5) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = radial(ctx, x, y, 0, w, [
        [0, 'rgba(255,145,90,0.28)'],
        [0.55, 'rgba(180,85,55,0.10)'],
        [1, 'rgba(80,40,30,0)'],
    ]);
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

// ------------------------------------------------------------------
// Аватар 2048×2048.
// ------------------------------------------------------------------
function buildAvatar(cutout) {
    const canvas = createCanvas(S, S);
    const ctx = canvas.getContext('2d', { alpha: true });

    // Фон.
    ctx.fillStyle = radial(ctx, S * 0.5, S * 0.42, 80, S * 0.72, [
        [0, '#1a211f'],
        [0.45, '#0b1114'],
        [1, '#05070a'],
    ]);
    ctx.fillRect(0, 0, S, S);

    // Тёплый свет сзади.
    glow(ctx, S * 0.56, S * 0.34, 880, 'rgba(255,120,65,0.34)', 0.9);
    glow(ctx, S * 0.34, S * 0.42, 680, 'rgba(89,227,145,0.16)', 0.9);

    // Радарная сетка.
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = C.green;
    ctx.lineWidth = 2;
    for (let r = 260; r <= 900; r += 128) {
        ctx.beginPath();
        ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
        ctx.stroke();
    }
    for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const r0 = i % 6 === 0 ? 840 : 878;
        ctx.beginPath();
        ctx.moveTo(S / 2 + Math.cos(a) * r0, S / 2 + Math.sin(a) * r0);
        ctx.lineTo(S / 2 + Math.cos(a) * 900, S / 2 + Math.sin(a) * 900);
        ctx.stroke();
    }
    ctx.restore();

    // Диагональные акценты.
    ctx.save();
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.moveTo(-40, 1600);
    ctx.lineTo(620, 2048);
    ctx.lineTo(300, 2048);
    ctx.lineTo(-40, 1800);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.moveTo(2100, 120);
    ctx.lineTo(1500, 0);
    ctx.lineTo(1840, 0);
    ctx.lineTo(2100, 90);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Портрет.
    const ph = 1960;
    const pw = ph;
    const px = S / 2 - pw / 2;
    const py = 90;

    // Свечение за портретом.
    ctx.save();
    ctx.shadowColor = 'rgba(255,120,60,0.45)';
    ctx.shadowBlur = 90;
    ctx.globalAlpha = 0.5;
    ctx.drawImage(cutout, px, py, pw, ph);
    ctx.restore();

    // Основной портрет с цветовым rim-light.
    const pc = createCanvas(S, S);
    const pctx = pc.getContext('2d');
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(cutout, px, py, pw, ph);
    pctx.globalCompositeOperation = 'source-atop';
    pctx.fillStyle = linear(ctx, 0, 0, S, 0, [
        [0, 'rgba(50,220,140,0.30)'],
        [0.28, 'rgba(50,220,140,0.04)'],
        [0.7, 'rgba(255,120,60,0.06)'],
        [1, 'rgba(255,130,60,0.32)'],
    ]);
    pctx.fillRect(0, 0, S, S);
    pctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(pc, 0, 0);

    // Виньетка.
    ctx.fillStyle = radial(ctx, S / 2, S * 0.48, 480, 1120, [
        [0, 'rgba(0,0,0,0)'],
        [0.72, 'rgba(0,0,0,0.16)'],
        [1, 'rgba(0,0,0,0.78)'],
    ]);
    ctx.fillRect(0, 0, S, S);

    // Нижняя плашка.
    const plateW = 1160;
    const plateH = 250;
    const plateX = (S - plateW) / 2;
    const plateY = 1670;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = 34;
    ctx.fillStyle = 'rgba(7,10,14,0.84)';
    ctx.beginPath();
    ctx.roundRect(plateX, plateY, plateW, plateH, 28);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = 'rgba(89,227,145,0.75)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(plateX, plateY, plateW, plateH, 28);
    ctx.stroke();

    // Маленький шеврон.
    ctx.save();
    ctx.translate(plateX + 108, plateY + 118);
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.moveTo(0, -42);
    ctx.lineTo(34, 22);
    ctx.lineTo(0, 8);
    ctx.lineTo(-34, 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // HAKI.
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = linear(ctx, plateX + 180, plateY + 60, plateX + 940, plateY + 60, [
        [0, '#ffffff'],
        [0.55, '#fff2dc'],
        [1, '#ffc45c'],
    ]);
    ctx.font = '900 138px Impact, "Arial Black", sans-serif';
    ctx.fillText('HAKI', plateX + 180, plateY + 112);
    ctx.fillStyle = 'rgba(226,235,230,0.74)';
    ctx.font = '600 27px "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'WAR THUNDER  •  БОЕВОЙ АДЪЮТАНТ', plateX + 186, plateY + 204, 3);
    ctx.restore();

    // Внешние кольца.
    ctx.save();
    ctx.lineWidth = 18;
    ctx.strokeStyle = linear(ctx, 0, 0, S, S, [
        [0, C.green],
        [0.42, 'rgba(255,196,92,0.95)'],
        [0.72, 'rgba(255,77,87,0.9)'],
        [1, 'rgba(89,227,145,0.9)'],
    ]);
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.482, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S * 0.462, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Угловые засечки.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 5;
    for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        const x = S / 2 + Math.cos(a) * S * 0.482;
        const y = S / 2 + Math.sin(a) * S * 0.482;
        ctx.beginPath();
        ctx.arc(x, y, 12, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.restore();

    drawGrain(ctx, S, S, 0.045);

    // Мягкая внешняя тень по краю.
    ctx.fillStyle = radial(ctx, S / 2, S / 2, S * 0.42, S * 0.5, [
        [0, 'rgba(0,0,0,0)'],
        [1, 'rgba(0,0,0,0.45)'],
    ]);
    ctx.fillRect(0, 0, S, S);

    return canvas;
}

// ------------------------------------------------------------------
// Баннер 2560×1440.
// ------------------------------------------------------------------
function buildBanner(cutout) {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d', { alpha: true });

    drawSky(ctx, W, H, 1970, 820);
    drawTopography(ctx, W, H);

    // Дальние дымы.
    drawSmoke(ctx, 1330, 1050, 1.5, 0.28);
    drawSmoke(ctx, 1780, 1020, 1.0, 0.22);
    drawSmoke(ctx, 940, 1000, 0.8, 0.18);

    // Самолёты в небе.
    drawJet(ctx, 1500, 300, 1.15, false);
    drawJet(ctx, 1640, 250, 0.78, false);
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = 'rgba(255,220,180,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(1440, 340);
    ctx.lineTo(1080, 420);
    ctx.moveTo(1600, 280);
    ctx.lineTo(1380, 330);
    ctx.stroke();
    ctx.restore();

    // Земляная пыль.
    drawDust(ctx, 690, 1280, 620, 150, 0.55);
    drawDust(ctx, 1180, 1320, 420, 100, 0.32);

    // Портрет.
    const gh = 1000;
    const gw = gh;
    const gx = 650 - gw / 2;
    const gy = 1280 - gh;

    // Тёплый контровой свет.
    ctx.save();
    ctx.shadowColor = 'rgba(255,115,60,0.38)';
    ctx.shadowBlur = 110;
    ctx.globalAlpha = 0.55;
    ctx.drawImage(cutout, gx, gy, gw, gh);
    ctx.restore();

    // Сам портрет с цветовым rim-light.
    const pc = createCanvas(W, H);
    const pctx = pc.getContext('2d');
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(cutout, gx, gy, gw, gh);
    pctx.globalCompositeOperation = 'source-atop';
    pctx.fillStyle = linear(ctx, gx, 0, gx + gw, 0, [
        [0, 'rgba(50,220,140,0.30)'],
        [0.2, 'rgba(50,220,140,0.03)'],
        [0.68, 'rgba(255,120,60,0.06)'],
        [1, 'rgba(255,130,60,0.32)'],
    ]);
    pctx.fillRect(0, 0, W, H);
    ctx.drawImage(pc, 0, 0);

    // Танк поверх нижней части портрета.
    drawTank(ctx, 720, 1270, 2.15);

    // Второй танк в глубине.
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.filter = 'blur(1.2px)';
    drawTank(ctx, 2030, 1120, 0.72);
    ctx.restore();

    // Затемнение справа под текст.
    ctx.fillStyle = linear(ctx, 1280, 0, W, 0, [
        [0, 'rgba(7,10,14,0)'],
        [0.36, 'rgba(7,10,14,0.55)'],
        [0.72, 'rgba(7,10,14,0.92)'],
        [1, 'rgba(7,10,14,0.98)'],
    ]);
    ctx.fillRect(1200, 0, W - 1200, H);

    // Тёплый оверлей.
    ctx.save();
    ctx.globalCompositeOperation = 'overlay';
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = linear(ctx, 0, 0, W, H, [
        [0, '#ff5a3a'],
        [0.5, '#7a1a18'],
        [1, '#ff8a3a'],
    ]);
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Виньетка.
    ctx.fillStyle = radial(ctx, W * 0.47, H * 0.48, 420, 1750, [
        [0, 'rgba(0,0,0,0)'],
        [0.72, 'rgba(0,0,0,0.12)'],
        [1, 'rgba(0,0,0,0.72)'],
    ]);
    ctx.fillRect(0, 0, W, H);

    drawEmbers(ctx, W, H, 110);

    // Радар за текстом.
    drawRadar(ctx, 2090, 760, 520, C.green, 0.12);

    // Разделитель.
    ctx.fillStyle = linear(ctx, 0, 0, 0, H, [
        [0, 'rgba(89,227,145,0)'],
        [0.2, 'rgba(89,227,145,0.8)'],
        [0.78, 'rgba(255,196,92,0.65)'],
        [1, 'rgba(255,77,87,0)'],
    ]);
    ctx.fillRect(1418, 120, 6, H - 240);

    // Текстовая группа.
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.82)';
    ctx.shadowBlur = 30;

    // Верхняя метка.
    ctx.fillStyle = C.green;
    ctx.fillRect(1508, 342, 90, 6);
    ctx.fillStyle = 'rgba(226,235,230,0.82)';
    ctx.font = '600 38px Bahnschrift, "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'WAR THUNDER', 1620, 358, 9);

    // HAKI.
    const hakiGrad = linear(ctx, 1500, 390, 2460, 700, [
        [0, '#ffffff'],
        [0.45, '#fff2dc'],
        [1, '#ffc45c'],
    ]);
    ctx.fillStyle = hakiGrad;
    ctx.font = '900 390px Impact, "Arial Black", sans-serif';
    ctx.fillText('HAKI', 1490, 720);

    // Под ним — полоса.
    ctx.fillStyle = C.gold;
    ctx.fillRect(1508, 776, 210, 7);
    ctx.fillStyle = C.red;
    ctx.fillRect(1730, 776, 86, 7);

    // Подзаголовок.
    ctx.fillStyle = '#f4f7f5';
    ctx.font = '700 64px Bahnschrift, "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'БОЕВОЙ АДЪЮТАНТ', 1508, 880, 3);

    ctx.fillStyle = 'rgba(226,235,230,0.60)';
    ctx.font = '500 32px "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'REPLAY  •  STATS  •  SQUADRON', 1510, 956, 7);

    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(226,235,230,0.38)';
    ctx.font = '500 25px "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'HAKI BOT  /  BeKuT SaN', 1510, 1260, 4);
    ctx.restore();

    // Нижняя линия.
    ctx.fillStyle = linear(ctx, 1500, 0, 2460, 0, [
        [0, 'rgba(89,227,145,0.85)'],
        [0.5, 'rgba(255,196,92,0.7)'],
        [1, 'rgba(255,77,87,0.8)'],
    ]);
    ctx.fillRect(1508, 1304, 930, 3);

    // Уголки рамки.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 3;
    const inset = 48;
    const len = 80;
    ctx.beginPath();
    ctx.moveTo(inset, inset + len); ctx.lineTo(inset, inset); ctx.lineTo(inset + len, inset);
    ctx.moveTo(W - inset - len, inset); ctx.lineTo(W - inset, inset); ctx.lineTo(W - inset, inset + len);
    ctx.moveTo(inset, H - inset - len); ctx.lineTo(inset, H - inset); ctx.lineTo(inset + len, H - inset);
    ctx.moveTo(W - inset - len, H - inset); ctx.lineTo(W - inset, H - inset); ctx.lineTo(W - inset, H - inset - len);
    ctx.stroke();
    ctx.restore();

    drawGrain(ctx, W, H, 0.05);

    return canvas;
}

// ------------------------------------------------------------------
const img = await loadImage(SRC);
console.log('Источник:', img.width + 'x' + img.height);
const cutout = cutoutPortrait(img);
fs.writeFileSync(path.join(ROOT, '_haki-cutout.png'), cutout.encodeSync('png'));

const avatar = buildAvatar(cutout);
fs.writeFileSync(path.join(ROOT, 'haki-avatar-2048.png'), avatar.encodeSync('png'));

const banner = buildBanner(cutout);
fs.writeFileSync(path.join(ROOT, 'haki-banner-2560x1440.png'), banner.encodeSync('png'));

console.log('Готово: haki-avatar-2048.png, haki-banner-2560x1440.png');
