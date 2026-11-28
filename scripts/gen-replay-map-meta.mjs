import fs from 'fs';

const meta = JSON.parse(fs.readFileSync('C:/Users/user/AppData/Local/Temp/opencode/wtmaps/level-meta-all.json', 'utf8'));
const lines = [];
for (const key of Object.keys(meta).sort()) {
    const v = meta[key];
    if (!v?.map0 || !v?.map1) continue;
    // В паре уровней blk-парсер отдаёт map0 как [[x,z],[x,z]] —
    // нормализуем, чтобы всегда получались четыре числа.
    const flat = (value) => Array.isArray(value) ? value.flat(Infinity) : [];
    const zero = flat(v.map0).slice(0, 2);
    const one = flat(v.map1).slice(-2);
    if (zero.length < 2 || one.length < 2) continue;
    const m = [...zero, ...one];
    const t = v.tank0 && v.tank1 ? [...flat(v.tank0).slice(-2), ...flat(v.tank1).slice(-2)] : null;
    let line = `    ${key}: { map: [${m[0]}, ${m[1]}, ${m[2]}, ${m[3]}]`;
    if (t) line += `, tank: [${t[0]}, ${t[1]}, ${t[2]}, ${t[3]}]`;
    line += ' },';
    lines.push(line);
}

const file = 'G:/BeKuT-main/BeKuT-main/replay-map-meta.js';
const current = fs.readFileSync(file, 'utf8');
const marker = '// Слаг уровня -> границы мира. Формат: [x0, z0, x1, z1].\nexport const LEVEL_META = Object.freeze({';
const start = current.indexOf(marker);
if (start < 0) throw new Error('LEVEL_META block not found');
const bodyStart = start + marker.length;
const end = current.indexOf('\n});', bodyStart);
if (end < 0) throw new Error('LEVEL_META block end not found');
const next = current.slice(0, bodyStart) + '\n' + lines.join('\n') + current.slice(end);
fs.writeFileSync(file, next, 'utf8');
console.log('written', lines.length, 'level entries');
