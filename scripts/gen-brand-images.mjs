// Аватар и баннер для бота 85squadron.
// Источник портрета: This Waifu Does Not Exist (CC0, public domain).
// https://gwern.net/TWDNE  —arton generator by Gwern Branwen.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve('assets/brand');
fs.mkdirSync(ROOT, { recursive: true });

const SRC = path.join(ROOT, '_candidates', '58000.jpg');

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

// Удаляем белый фон портрета заливкой от краёв (только связанные светлые пиксели).
async function loadCutout() {
  const img = await loadImage(SRC);
  const raw = createCanvas(img.width, img.height);
  const rawCtx = raw.getContext('2d');
  rawCtx.drawImage(img, 0, 0);
  const rawData = rawCtx.getImageData(0, 0, img.width, img.height).data;

  // Убираем чёрные поля по бокам оригинального скриншота.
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
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, left, 0, w, h, 0, 0, w, h);
  const idata = ctx.getImageData(0, 0, w, h);
  const d = idata.data;
  const seen = new Uint8Array(w * h);
  const stack = [];
  // Фон — почти чистое белый; светлые пряди волос остаются нетронутыми.
  const isBg = (i) => {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    return r > 250 && g > 250 && b > 250;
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
  // Убираем светлый ореол по краям выреза (антиалиасинг старого фона).
  for (let i = 0; i < w * h; i++) {
    if (d[i * 4 + 3] === 0) continue;
    const bright = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    if (bright > 238) {
      d[i * 4 + 3] = Math.max(0, Math.round(d[i * 4 + 3] * (255 - bright) / 17));
    }
  }
  ctx.putImageData(idata, 0, 0);
  return canvas;
}

const cutout = await loadCutout();
fs.writeFileSync(path.join(ROOT, '_waifu-cutout.png'), cutout.encodeSync('png'));

function spacedText(ctx, text, x, y, spacing, align = 'left') {
  const chars = [...text];
  const widths = chars.map((c) => ctx.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let cur = align === 'center' ? x - total / 2 : align === 'right' ? x - total : x;
  ctx.textAlign = 'left';
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cur, y);
    cur += widths[i] + spacing;
  }
  return total;
}

function drawGlowDot(ctx, x, y, r, color) {
  ctx.fillStyle = radial(ctx, x, y, 0, r, [
    [0, color],
    [1, 'rgba(255,200,120,0)'],
  ]);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

// Танк в профиль — силуэт на фоне заката.
function drawTank(ctx, cx, cy, scale) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Гусеницы
  ctx.fillStyle = '#0b0508';
  ctx.beginPath();
  ctx.roundRect(-205, -2, 410, 74, 34);
  ctx.fill();
  ctx.fillStyle = '#241017';
  for (let i = -165; i <= 165; i += 42) {
    ellipse(ctx, i, 35, 16, 16, '#241017');
    ellipse(ctx, i, 35, 6, 6, '#5a2a22');
  }
  ctx.strokeStyle = 'rgba(255,150,90,0.5)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-198, -2);
  ctx.lineTo(198, -2);
  ctx.stroke();

  // Корпус
  ctx.fillStyle = '#12080b';
  ctx.beginPath();
  ctx.moveTo(-190, -12);
  ctx.lineTo(-160, -52);
  ctx.lineTo(120, -52);
  ctx.lineTo(185, -12);
  ctx.lineTo(185, 4);
  ctx.lineTo(-190, 4);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,170,100,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-160, -52);
  ctx.lineTo(120, -52);
  ctx.lineTo(185, -12);
  ctx.stroke();

  // Башня
  ctx.fillStyle = '#0d0609';
  ctx.beginPath();
  ctx.moveTo(-78, -56);
  ctx.lineTo(-52, -92);
  ctx.lineTo(68, -92);
  ctx.lineTo(98, -64);
  ctx.lineTo(82, -50);
  ctx.lineTo(-68, -50);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,180,110,0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-52, -92);
  ctx.lineTo(68, -92);
  ctx.lineTo(98, -64);
  ctx.stroke();

  // Ствол
  ctx.fillStyle = '#0d0609';
  ctx.fillRect(88, -80, 168, 13);
  ctx.fillRect(250, -84, 16, 21);
  ctx.strokeStyle = 'rgba(255,170,100,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(90, -80);
  ctx.lineTo(255, -80);
  ctx.stroke();

  // Антенна и люк
  ctx.strokeStyle = '#0d0609';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-40, -92);
  ctx.lineTo(-52, -150);
  ctx.stroke();
  ellipse(ctx, 30, -94, 18, 7, '#0d0609');

  ctx.restore();
}

function drawSunset(ctx, w, h, sunX, sunY) {
  ctx.fillStyle = linear(ctx, 0, 0, 0, h, [
    [0, '#100409'],
    [0.28, '#3a0a12'],
    [0.55, '#8c241b'],
    [0.74, '#d95426'],
    [0.9, '#2a0a0d'],
    [1, '#080305'],
  ]);
  ctx.fillRect(0, 0, w, h);

  drawGlowDot(ctx, sunX, sunY, 230, 'rgba(255,170,80,0.75)');
  ellipse(ctx, sunX, sunY, 58, 58, '#ffd08a');
  ellipse(ctx, sunX, sunY, 44, 44, '#ffe6b0');

  // Облака
  for (let i = 0; i < 9; i++) {
    const y = 70 + i * 28;
    const x = ((i * 173) % (w + 400)) - 200;
    ctx.globalAlpha = 0.06 + (i % 3) * 0.025;
    ellipse(ctx, x, y, 190 + (i % 4) * 55, 9 + (i % 3) * 4, '#ffd2a8');
    ctx.globalAlpha = 1;
  }

  // Дальние холмы
  ctx.fillStyle = '#1a070b';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.72);
  ctx.bezierCurveTo(w * 0.2, h * 0.64, w * 0.38, h * 0.75, w * 0.58, h * 0.69);
  ctx.bezierCurveTo(w * 0.78, h * 0.63, w * 0.9, h * 0.72, w, h * 0.66);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Земля
  ctx.fillStyle = linear(ctx, 0, h * 0.78, 0, h, [
    [0, '#140609'],
    [1, '#050203'],
  ]);
  ctx.fillRect(0, h * 0.78, w, h * 0.22);
}

// ---------------- АВАТАР ----------------
{
  const S = 512;
  const canvas = createCanvas(S, S);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = linear(ctx, 0, 0, S, S, [
    [0, '#b81927'],
    [0.45, '#6d0812'],
    [1, '#160307'],
  ]);
  ctx.fillRect(0, 0, S, S);
  drawGlowDot(ctx, 256, 215, 300, 'rgba(255,120,90,0.55)');

  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.lineWidth = 3;
  for (let r = 100; r < 380; r += 78) {
    ctx.beginPath();
    ctx.arc(256, 230, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Портрет (с лёгким красным тоном поверх)
  const size = 356;
  ctx.drawImage(cutout, 256 - size / 2, 205 - size / 2, size, size);
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = linear(ctx, 0, 0, S, S, [
    [0, '#ffb0a0'],
    [1, '#5a0010'],
  ]);
  ctx.fillRect(0, 0, S, S);
  ctx.restore();

  // Красно-чёрное виньетирование
  const vig = radial(ctx, 256, 220, 130, 330, [
    [0, 'rgba(0,0,0,0)'],
    [1, 'rgba(8,0,2,0.78)'],
  ]);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, S, S);

  // Плашка внизу
  ctx.fillStyle = 'rgba(12,2,6,0.86)';
  ctx.beginPath();
  ctx.roundRect(96, 424, 320, 56, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,80,90,0.9)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#fff1ed';
  ctx.font = '900 34px Impact, "Arial Black", sans-serif';
  ctx.textBaseline = 'middle';
  spacedText(ctx, '85 SQUADRON', 256, 454, 2, 'center');

  fs.writeFileSync(path.join(ROOT, 'bot-avatar-512.png'), canvas.encodeSync('png'));
}

// ---------------- БАННЕР ----------------
{
  const W = 960;
  const H = 540;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  drawSunset(ctx, W, H, 655, 300);

  // Дым/искры
  for (let i = 0; i < 22; i++) {
    const x = 60 + ((i * 137) % 840);
    const y = 90 + ((i * 211) % 300);
    ctx.globalAlpha = 0.1 + (i % 4) * 0.04;
    ellipse(ctx, x, y, 2 + (i % 3), 2 + (i % 3), '#ffd6a0');
  }
  ctx.globalAlpha = 1;

  // Девушка «сидит» на танке
  const gh = 310;
  const gw = gh;
  ctx.drawImage(cutout, 228 - gw / 2, 232 - gh / 2, gw, gh);

  // Танк поверх нижней части портрета
  drawTank(ctx, 232, 432, 0.92);

  // Затемнение справа под текст
  ctx.fillStyle = linear(ctx, 430, 0, W, 0, [
    [0, 'rgba(10,1,4,0)'],
    [0.42, 'rgba(10,1,4,0.68)'],
    [1, 'rgba(8,0,3,0.95)'],
  ]);
  ctx.fillRect(430, 0, W - 430, H);

  // Красный градиент поверх всей сцены
  ctx.save();
  ctx.globalCompositeOperation = 'overlay';
  ctx.globalAlpha = 0.34;
  ctx.fillStyle = linear(ctx, 0, 0, W, H, [
    [0, '#ff2a3a'],
    [0.5, '#900010'],
    [1, '#ff3a2a'],
  ]);
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Виньетирование
  ctx.fillStyle = radial(ctx, W / 2, H / 2, 180, 620, [
    [0, 'rgba(0,0,0,0)'],
    [1, 'rgba(0,0,0,0.72)'],
  ]);
  ctx.fillRect(0, 0, W, H);

  // Разделитель
  ctx.fillStyle = linear(ctx, 466, 0, 476, 0, [
    [0, 'rgba(255,80,90,0)'],
    [0.5, 'rgba(255,100,100,0.85)'],
    [1, 'rgba(255,80,90,0)'],
  ]);
  ctx.fillRect(466, 62, 10, H - 124);

  // Текст
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = 16;

  ctx.fillStyle = '#fff0ea';
  ctx.font = '900 168px Impact, "Arial Black", sans-serif';
  ctx.fillText('85', 520, 220);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 68px Impact, "Arial Black", sans-serif';
  spacedText(ctx, 'SQUADRON', 522, 296, 3);

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ff4b55';
  ctx.fillRect(523, 326, 120, 5);

  ctx.fillStyle = 'rgba(255,238,235,0.9)';
  ctx.font = '600 24px "Segoe UI", Arial, sans-serif';
  spacedText(ctx, 'АДЪЮТАНТ ПОЛКА', 523, 372, 2);

  ctx.fillStyle = 'rgba(255,215,210,0.6)';
  ctx.font = '500 19px "Segoe UI", Arial, sans-serif';
  spacedText(ctx, 'WAR THUNDER  •  DISCORD BOT', 523, 408, 3);
  ctx.restore();

  fs.writeFileSync(path.join(ROOT, 'bot-banner-960x540.png'), canvas.encodeSync('png'));
}

console.log('Готово: bot-avatar-512.png, bot-banner-960x540.png');
