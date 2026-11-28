// Haki — финальные аватар 2048×2048 и баннер 2560×1440.
// Портрет сгенерирован Pollinations (free), очищен от водяного знака и апскейлен с sharpening.
// Остальное — векторная графика, поэтому текст и HUD остаются резкими в 2K.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('assets/brand');
const SRC = path.join(ROOT, '_haki-portrait-hq.png');
fs.mkdirSync(ROOT, { recursive: true });

const AW = 2048;
const AH = 2048;
const BW = 2560;
const BH = 1440;

const C = {
    ink: '#05080b',
    panel: '#0a0f12',
    text: '#f3f7f4',
    dim: 'rgba(226,235,230,0.62)',
    green: '#52e39a',
    greenDeep: '#0d6b46',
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

function glow(ctx, x, y, r, color, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = radial(ctx, x, y, 0, r, [
        [0, color],
        [0.5, color.replace(/[\d.]+\)$/, '0.32)')],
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

function fitFont(ctx, text, weight, family, size, maxWidth) {
    let s = size;
    do {
        ctx.font = `${weight} ${Math.round(s)}px ${family}`;
        if (ctx.measureText(text).width <= maxWidth) break;
        s -= 4;
    } while (s > 20);
    return s;
}

function grain(ctx, w, h, alpha = 0.05) {
    const tile = createCanvas(180, 120);
    const tctx = tile.getContext('2d');
    const idata = tctx.createImageData(180, 120);
    let seed = 90210;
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

function drawGrid(ctx, w, h, step = 64, alpha = 0.055) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = C.green;
    ctx.lineWidth = 1;
    for (let x = 0; x <= w; x += step) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
    }
    for (let y = 0; y <= h; y += step) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }
    ctx.restore();
}

function drawTopo(ctx, w, h, ox, oy, alpha = 0.10) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = C.green;
    ctx.lineWidth = 1.2;
    for (let layer = 0; layer < 10; layer++) {
        const baseY = oy + layer * 62;
        ctx.beginPath();
        for (let x = ox - 200; x <= w + 200; x += 26) {
            const y = baseY
                + Math.sin(x * 0.0042 + layer * 0.75) * (26 + layer * 3)
                + Math.sin(x * 0.011 + layer * 1.6) * 9;
            if (x === ox - 200) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.stroke();
    }
    ctx.restore();
}

function drawRadar(ctx, x, y, r, color, alpha = 0.14) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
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
    for (let i = 0; i < 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const r0 = r * (i % 4 === 0 ? 0.93 : 0.97);
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.arc(x, y, r, -0.65, -0.15);
    ctx.closePath();
    ctx.fillStyle = 'rgba(82,227,154,0.06)';
    ctx.fill();
    ctx.restore();
}

function drawEmbers(ctx, w, h, count = 130) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < count; i++) {
        const x = (i * 983 + 271) % w;
        const y = h * 0.12 + ((i * 577 + 131) % Math.floor(h * 0.9));
        const r = 0.8 + (i % 4) * 0.8;
        const a = 0.05 + (i % 5) * 0.035;
        ctx.fillStyle = `rgba(255,${155 + (i % 4) * 15},${70 + (i % 3) * 18},${a})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

function drawJet(ctx, x, y, scale, flip = false, alpha = 0.5) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.scale(flip ? -scale : scale, scale);
    ctx.fillStyle = '#070b0b';
    ctx.strokeStyle = 'rgba(82,227,154,0.42)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(7, -5);
    ctx.lineTo(48, 9);
    ctx.lineTo(48, 15);
    ctx.lineTo(8, 8);
    ctx.lineTo(7, 25);
    ctx.lineTo(-7, 25);
    ctx.lineTo(-8, 8);
    ctx.lineTo(-48, 15);
    ctx.lineTo(-48, 9);
    ctx.lineTo(-7, -5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,140,80,0.8)';
    ctx.beginPath();
    ctx.moveTo(-4, 25);
    ctx.lineTo(0, 42);
    ctx.lineTo(4, 25);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function drawTankSilhouette(ctx, cx, cy, scale, alpha = 0.16) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#020504';
    ctx.strokeStyle = 'rgba(82,227,154,0.55)';
    ctx.lineWidth = 3;

    // tracks
    ctx.beginPath();
    ctx.roundRect(-330, 0, 660, 108, 48);
    ctx.fill();
    ctx.stroke();

    // road wheels
    ctx.fillStyle = '#07100c';
    for (let i = -270; i <= 270; i += 54) {
        ctx.beginPath();
        ctx.arc(i, 54, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(82,227,154,0.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }

    // hull
    ctx.fillStyle = '#030706';
    ctx.strokeStyle = 'rgba(82,227,154,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-300, -12);
    ctx.lineTo(-258, -82);
    ctx.lineTo(140, -82);
    ctx.lineTo(290, -20);
    ctx.lineTo(290, 8);
    ctx.lineTo(-300, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // turret
    ctx.beginPath();
    ctx.moveTo(-138, -88);
    ctx.lineTo(-96, -168);
    ctx.lineTo(96, -168);
    ctx.lineTo(154, -98);
    ctx.lineTo(128, -80);
    ctx.lineTo(-118, -80);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // gun
    ctx.fillStyle = '#020504';
    ctx.fillRect(146, -154, 310, 20);
    ctx.strokeRect(146, -154, 310, 20);

    // antenna
    ctx.strokeStyle = 'rgba(82,227,154,0.42)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-82, -166);
    ctx.lineTo(-112, -286);
    ctx.stroke();

    ctx.restore();
}

function drawPortrait(ctx, img, dx, dy, dw, dh) {
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const scale = Math.max(dw / img.width, dh / img.height);
    const sw = img.width * scale;
    const sh = img.height * scale;
    ctx.drawImage(img, dx + (dw - sw) / 2, dy + (dh - sh) / 2, sw, sh);
    ctx.restore();
}

function clipPanel(ctx, x, y, w, h, cutTR, cutBL) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - cutTR, y);
    ctx.lineTo(x + w, y + cutTR);
    ctx.lineTo(x + w, y + h - cutBL);
    ctx.lineTo(x + w - cutBL, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
}

function drawBanner(img) {
    const canvas = createCanvas(BW, BH);
    const ctx = canvas.getContext('2d', { alpha: true });

    // --- фон -------------------------------------------------------
    ctx.fillStyle = '#05080b';
    ctx.fillRect(0, 0, BW, BH);

    ctx.fillStyle = radial(ctx, 620, 660, 80, 1400, [
        [0, 'rgba(255,120,60,0.20)'],
        [0.38, 'rgba(255,90,45,0.10)'],
        [1, 'rgba(0,0,0,0)'],
    ]);
    ctx.fillRect(0, 0, BW, BH);

    ctx.fillStyle = radial(ctx, 2080, 650, 80, 1500, [
        [0, 'rgba(26,80,57,0.36)'],
        [0.5, 'rgba(8,26,20,0.18)'],
        [1, 'rgba(0,0,0,0)'],
    ]);
    ctx.fillRect(0, 0, BW, BH);

    drawGrid(ctx, BW, BH, 64, 0.045);
    drawTopo(ctx, BW, BH, 1050, 760, 0.115);
    drawRadar(ctx, 2080, 660, 530, C.green, 0.12);

    // Диагональные полосы.
    ctx.save();
    ctx.globalAlpha = 0.20;
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.moveTo(1110, BH);
    ctx.lineTo(1220, BH);
    ctx.lineTo(1500, 0);
    ctx.lineTo(1390, 0);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = C.gold;
    ctx.beginPath();
    ctx.moveTo(1260, BH);
    ctx.lineTo(1282, BH);
    ctx.lineTo(1562, 0);
    ctx.lineTo(1540, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Самолёты и следы.
    ctx.save();
    ctx.globalAlpha = 0.30;
    ctx.strokeStyle = 'rgba(255,220,180,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2140, 330);
    ctx.bezierCurveTo(1900, 310, 1640, 380, 1370, 460);
    ctx.moveTo(2300, 270);
    ctx.bezierCurveTo(2070, 260, 1880, 300, 1700, 350);
    ctx.stroke();
    ctx.restore();
    drawJet(ctx, 2250, 250, 0.95, false, 0.55);
    drawJet(ctx, 2390, 318, 0.62, false, 0.38);

    // Танк в глубине.
    drawTankSilhouette(ctx, 1990, 1260, 1.20, 0.20);
    drawTankSilhouette(ctx, 2400, 1380, 0.80, 0.12);

    drawEmbers(ctx, BW, BH, 150);

    // --- портретная панель ----------------------------------------
    const px = 80;
    const py = 70;
    const pw = 1000;
    const ph = 1300;
    const cut = 120;

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 60;
    ctx.fillStyle = '#05080a';
    clipPanel(ctx, px, py, pw, ph, cut, 90);
    ctx.fill();
    ctx.restore();

    ctx.save();
    clipPanel(ctx, px, py, pw, ph, cut, 90);
    ctx.clip();
    drawPortrait(ctx, img, px, py, pw, ph);

    // Цветокоррекция и свет.
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = linear(ctx, px, py, px + pw, py + ph, [
        [0, 'rgba(20,180,110,0.24)'],
        [0.45, 'rgba(0,0,0,0)'],
        [1, 'rgba(255,110,50,0.18)'],
    ]);
    ctx.fillRect(px, py, pw, ph);
    ctx.globalCompositeOperation = 'source-over';

    // Низ и верх — в темноту.
    ctx.fillStyle = linear(ctx, 0, py + ph * 0.66, 0, py + ph, [
        [0, 'rgba(5,8,11,0)'],
        [0.72, 'rgba(5,8,11,0.55)'],
        [1, 'rgba(5,8,11,0.96)'],
    ]);
    ctx.fillRect(px, py + ph * 0.55, pw, ph * 0.45);

    ctx.fillStyle = linear(ctx, 0, py, 0, py + 300, [
        [0, 'rgba(5,8,11,0.48)'],
        [1, 'rgba(5,8,11,0)'],
    ]);
    ctx.fillRect(px, py, pw, 300);

    // Тонкая сканирующая полоса.
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = C.green;
    ctx.fillRect(px, py + 340, pw, 2);
    ctx.fillRect(px, py + 360, pw, 1);
    ctx.globalAlpha = 1;

    // Диагональная тень справа, чтобы панель не спорила с текстом.
    ctx.fillStyle = linear(ctx, px + pw - 260, 0, px + pw, 0, [
        [0, 'rgba(5,8,11,0)'],
        [1, 'rgba(5,8,11,0.55)'],
    ]);
    ctx.fillRect(px + pw - 260, py, 260, ph);
    ctx.restore();

    // Рамка панели.
    ctx.save();
    ctx.strokeStyle = 'rgba(82,227,154,0.72)';
    ctx.lineWidth = 3;
    clipPanel(ctx, px, py, pw, ph, cut, 90);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,196,92,0.32)';
    ctx.lineWidth = 1;
    clipPanel(ctx, px + 14, py + 14, pw - 28, ph - 28, cut - 12, 78);
    ctx.stroke();
    ctx.restore();

    // Уголки / HUD.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 3;
    const corners = [
        [px + 26, py + 26, 1, 1],
        [px + pw - cut - 30, py + 26, -1, 1],
        [px + pw - 30, py + ph - 100, -1, -1],
        [px + 26, py + ph - 26, 1, -1],
    ];
    for (const [x, y, sx, sy] of corners) {
        ctx.beginPath();
        ctx.moveTo(x + 40 * sx, y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + 40 * sy);
        ctx.stroke();
    }
    ctx.restore();

    // Верхний ярлык панели.
    ctx.save();
    ctx.fillStyle = 'rgba(5,8,11,0.82)';
    ctx.strokeStyle = 'rgba(82,227,154,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(px + 42, py + 42, 380, 58, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.arc(px + 70, py + 71, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#dff7e9';
    ctx.font = '600 24px Bahnschrift, "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'TACTICAL AI  //  UNIT 01', px + 92, py + 80, 2.4);
    ctx.restore();

    // Нижняя карточка досье.
    ctx.save();
    const cardY = py + ph - 176;
    ctx.fillStyle = 'rgba(5,8,11,0.88)';
    ctx.beginPath();
    ctx.roundRect(px + 40, cardY, pw - 80, 116, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,196,92,0.30)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = C.green;
    ctx.fillRect(px + 40, cardY, 8, 116);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 52px Impact, "Arial Black", sans-serif';
    ctx.fillText('HAKI', px + 76, cardY + 68);
    ctx.fillStyle = 'rgba(226,235,230,0.62)';
    ctx.font = '600 21px Bahnschrift, "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'БОЕВОЙ АДЪЮТАНТ', px + 212, cardY + 53, 2.2);
    spacedText(ctx, 'STATUS: ONLINE', px + 212, cardY + 86, 2.2);

    ctx.fillStyle = C.gold;
    ctx.beginPath();
    ctx.arc(px + pw - 94, cardY + 58, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(226,235,230,0.52)';
    ctx.font = '500 19px "Segoe UI", Arial, sans-serif';
    ctx.fillText('2K', px + pw - 76, cardY + 66);
    ctx.restore();

    // --- текстовая группа ----------------------------------------
    const tx = 1190;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 34;

    // Верхняя метка.
    ctx.fillStyle = C.green;
    ctx.fillRect(tx, 238, 90, 6);
    ctx.fillStyle = 'rgba(226,235,230,0.82)';
    ctx.font = '600 38px Bahnschrift, "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'WAR THUNDER', tx + 116, 256, 10);

    // HAKI.
    const hakiSize = fitFont(ctx, 'HAKI', 900, 'Impact, "Arial Black", sans-serif', 430, 1230);
    const hakiGrad = linear(ctx, tx, 330, tx + 1240, 690, [
        [0, '#ffffff'],
        [0.42, '#f6fff9'],
        [0.78, '#ffe4b0'],
        [1, '#ffc45c'],
    ]);
    ctx.fillStyle = hakiGrad;
    ctx.font = `900 ${hakiSize}px Impact, "Arial Black", sans-serif`;
    ctx.fillText('HAKI', tx - 4, 680);

    // Подчёркивание.
    ctx.fillStyle = C.gold;
    ctx.fillRect(tx, 724, 260, 9);
    ctx.fillStyle = C.red;
    ctx.fillRect(tx + 282, 724, 110, 9);
    ctx.fillStyle = 'rgba(82,227,154,0.9)';
    ctx.fillRect(tx + 414, 724, 42, 9);

    // Подзаголовок.
    ctx.fillStyle = C.text;
    const subSize = fitFont(ctx, 'БОЕВОЙ АДЪЮТАНТ', 700, 'Bahnschrift, "Segoe UI", Arial, sans-serif', 68, 1200);
    ctx.font = `700 ${subSize}px Bahnschrift, "Segoe UI", Arial, sans-serif`;
    spacedText(ctx, 'БОЕВОЙ АДЪЮТАНТ', tx, 815, 3);

    ctx.fillStyle = 'rgba(226,235,230,0.58)';
    ctx.font = '500 31px "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'REPLAY  •  STATS  •  SQUADRON', tx + 2, 884, 7);

    // Три мини-пункта.
    const items = [
        ['01', 'РЕПЛЕИ', 'GROUND / AIR'],
        ['02', 'СТАТИСТИКА', 'LIVE DATA'],
        ['03', 'СКВАДРОН', 'ROSTER'],
    ];
    const iy = 980;
    const iw = 372;
    for (let i = 0; i < items.length; i++) {
        const x = tx + i * (iw + 26);
        ctx.fillStyle = 'rgba(8,13,15,0.72)';
        ctx.strokeStyle = 'rgba(82,227,154,0.26)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(x, iy, iw, 118, 12);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = 'rgba(255,196,92,0.95)';
        ctx.font = '900 30px Bahnschrift, "Segoe UI", Arial, sans-serif';
        ctx.fillText(items[i][0], x + 22, iy + 42);

        ctx.fillStyle = '#eef8f2';
        ctx.font = '700 29px Bahnschrift, "Segoe UI", Arial, sans-serif';
        spacedText(ctx, items[i][1], x + 78, iy + 42, 1.5);

        ctx.fillStyle = 'rgba(226,235,230,0.42)';
        ctx.font = '500 18px "Segoe UI", Arial, sans-serif';
        spacedText(ctx, items[i][2], x + 22, iy + 86, 2.2);
    }

    // Нижняя подпись.
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(226,235,230,0.40)';
    ctx.font = '500 25px "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'HAKI BOT  /  BeKuT SaN', tx, 1300, 4);

    // Линия справа.
    ctx.fillStyle = linear(ctx, 0, 0, 0, 120, [
        [0, 'rgba(82,227,154,0.0)'],
        [0.35, 'rgba(82,227,154,0.8)'],
        [1, 'rgba(255,196,92,0.0)'],
    ]);
    ctx.fillRect(BW - 92, 760, 3, 380);
    ctx.restore();

    // Виньетка.
    ctx.fillStyle = radial(ctx, BW * 0.46, BH * 0.47, 420, 1800, [
        [0, 'rgba(0,0,0,0)'],
        [0.68, 'rgba(0,0,0,0.10)'],
        [1, 'rgba(0,0,0,0.72)'],
    ]);
    ctx.fillRect(0, 0, BW, BH);

    // Рамка.
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, BW - 72, BH - 72);
    ctx.strokeStyle = 'rgba(82,227,154,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(50, 50, BW - 100, BH - 100);
    ctx.restore();

    grain(ctx, BW, BH, 0.045);
    return canvas;
}

function drawAvatar(img) {
    const canvas = createCanvas(AW, AH);
    const ctx = canvas.getContext('2d', { alpha: true });

    // Фон.
    ctx.fillStyle = radial(ctx, AW * 0.5, AH * 0.45, 80, AW * 0.72, [
        [0, '#11201a'],
        [0.5, '#08100d'],
        [1, '#040706'],
    ]);
    ctx.fillRect(0, 0, AW, AH);

    glow(ctx, AW * 0.58, AH * 0.38, 900, 'rgba(255,120,60,0.30)', 0.9);
    glow(ctx, AW * 0.35, AH * 0.42, 700, 'rgba(82,227,154,0.18)', 0.9);

    drawGrid(ctx, AW, AH, 64, 0.06);
    drawRadar(ctx, AW / 2, AH / 2, 930, C.green, 0.13);

    // Диагональные акценты.
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = C.red;
    ctx.beginPath();
    ctx.moveTo(-40, 1510);
    ctx.lineTo(640, AH);
    ctx.lineTo(280, AH);
    ctx.lineTo(-40, 1760);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.green;
    ctx.beginPath();
    ctx.moveTo(AW + 40, 300);
    ctx.lineTo(1450, 0);
    ctx.lineTo(1830, 0);
    ctx.lineTo(AW + 40, 160);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Круглый портрет.
    const cx = AW / 2;
    const cy = AH * 0.48;
    const r = 742;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();

    drawPortrait(ctx, img, cx - r, cy - r, r * 2, r * 2);

    // Цветокор.
    ctx.globalCompositeOperation = 'overlay';
    ctx.fillStyle = linear(ctx, cx - r, cy - r, cx + r, cy + r, [
        [0, 'rgba(20,180,110,0.24)'],
        [0.42, 'rgba(0,0,0,0)'],
        [1, 'rgba(255,110,50,0.22)'],
    ]);
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.globalCompositeOperation = 'source-over';

    // Низ в темноту.
    ctx.fillStyle = linear(ctx, 0, cy + r * 0.35, 0, cy + r, [
        [0, 'rgba(4,7,6,0)'],
        [0.62, 'rgba(4,7,6,0.52)'],
        [1, 'rgba(4,7,6,0.92)'],
    ]);
    ctx.fillRect(cx - r, cy + r * 0.2, r * 2, r * 0.8);

    // Виньетка внутри.
    ctx.fillStyle = radial(ctx, cx, cy, r * 0.35, r, [
        [0, 'rgba(0,0,0,0)'],
        [0.72, 'rgba(0,0,0,0.08)'],
        [1, 'rgba(0,0,0,0.55)'],
    ]);
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();

    // Кольца.
    ctx.save();
    ctx.lineWidth = 16;
    ctx.strokeStyle = linear(ctx, cx - r, cy - r, cx + r, cy + r, [
        [0, C.green],
        [0.38, 'rgba(255,196,92,0.95)'],
        [0.7, 'rgba(255,77,87,0.9)'],
        [1, 'rgba(82,227,154,0.9)'],
    ]);
    ctx.beginPath();
    ctx.arc(cx, cy, r + 10, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 40, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(82,227,154,0.35)';
    ctx.beginPath();
    ctx.arc(cx, cy, r + 72, 0, Math.PI * 2);
    ctx.stroke();

    // Засечки.
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 5;
    for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r0 = r + 58;
        const r1 = r + (i % 2 === 0 ? 94 : 80);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.stroke();
    }
    ctx.restore();

    // Подпись HAKI на груди.
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 30;

    const nameY = 1630;
    const nameGrad = linear(ctx, cx - 300, nameY, cx + 300, nameY, [
        [0, '#ffffff'],
        [0.55, '#f7fff9'],
        [1, '#ffc45c'],
    ]);
    ctx.fillStyle = nameGrad;
    ctx.font = '900 160px Impact, "Arial Black", sans-serif';
    ctx.fillText('HAKI', cx, nameY);

    ctx.shadowBlur = 10;
    ctx.fillStyle = 'rgba(239,250,244,0.82)';
    ctx.font = '700 24px Bahnschrift, "Segoe UI", Arial, sans-serif';
    spacedText(ctx, 'БОЕВОЙ АДЪЮТАНТ', cx, 1680, 2, 'center');

    ctx.fillStyle = C.green;
    ctx.fillRect(cx - 120, 1708, 240, 4);
    ctx.restore();

    // Внешняя тень по краю.
    ctx.fillStyle = radial(ctx, cx, cy, AW * 0.41, AW * 0.5, [
        [0, 'rgba(0,0,0,0)'],
        [1, 'rgba(0,0,0,0.52)'],
    ]);
    ctx.fillRect(0, 0, AW, AH);

    grain(ctx, AW, AH, 0.04);
    return canvas;
}

const img = await loadImage(SRC);
console.log('Портрет:', img.width + 'x' + img.height);

const avatar = drawAvatar(img);
const avatarPng = avatar.encodeSync('png');
const avatarJpg = avatar.encodeSync('jpeg', 92);
fs.writeFileSync(path.join(ROOT, 'haki-avatar-2048.png'), avatarPng);
fs.writeFileSync(path.join(ROOT, 'haki-avatar-2048.jpg'), avatarJpg);

const banner = drawBanner(img);
const bannerPng = banner.encodeSync('png');
const bannerJpg = banner.encodeSync('jpeg', 93);
fs.writeFileSync(path.join(ROOT, 'haki-banner-2560x1440.png'), bannerPng);
fs.writeFileSync(path.join(ROOT, 'haki-banner-2560x1440.jpg'), bannerJpg);

// Превью в родном размере Discord.
const small = createCanvas(960, 540);
const sctx = small.getContext('2d');
sctx.imageSmoothingEnabled = true;
sctx.imageSmoothingQuality = 'high';
sctx.drawImage(banner, 0, 0, 960, 540);
fs.writeFileSync(path.join(ROOT, 'haki-banner-960x540.jpg'), small.encodeSync('jpeg', 94));

console.log('avatar png', (avatarPng.length / 1024 / 1024).toFixed(2) + ' MB');
console.log('avatar jpg', (avatarJpg.length / 1024 / 1024).toFixed(2) + ' MB');
console.log('banner png', (bannerPng.length / 1024 / 1024).toFixed(2) + ' MB');
console.log('banner jpg', (bannerJpg.length / 1024 / 1024).toFixed(2) + ' MB');
