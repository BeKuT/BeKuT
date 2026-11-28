import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve('assets/brand/_candidates');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
const cell = 240;
const cols = 5;
const rows = Math.ceil(files.length / cols);
const canvas = createCanvas(cols * cell, rows * cell);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#111';
ctx.fillRect(0, 0, canvas.width, canvas.height);
for (let i = 0; i < files.length; i++) {
  const img = await loadImage(path.join(dir, files[i]));
  const x = (i % cols) * cell;
  const y = Math.floor(i / cols) * cell;
  ctx.drawImage(img, x, y + 24, cell, cell - 24);
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText(files[i].replace('.jpg', ''), x + 8, y + 20);
}
fs.writeFileSync(path.resolve('assets/brand/_sheet.jpg'), canvas.encodeSync('jpeg', 85));
console.log('sheet ok', files.length);
