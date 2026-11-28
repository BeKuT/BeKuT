// Генерация кандидатов Haki через Pollinations (free, без nologo).
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('C:/Users/user/AppData/Local/Temp/opencode/wtmaps/haki-gen');
fs.mkdirSync(OUT, { recursive: true });

const base = 'Japanese anime style, 2D cel shading, clean crisp lineart, masterpiece key visual, highly detailed, ';
const prompts = [
    { id: 'a', seed: 73101, text: base + 'beautiful female tank commander, long silver hair, sharp green eyes, black tactical military uniform with emerald accents, confident expression, standing beside a modern main battle tank, dramatic sunset battlefield, smoke and embers, cinematic rim light, wide shot' },
    { id: 'b', seed: 73102, text: base + 'gorgeous female military commander, long dark red hair, amber eyes, olive tanker jacket and black beret, arms crossed, main battle tank behind her, golden hour dusty battlefield, dramatic lighting' },
    { id: 'c', seed: 73103, text: base + 'confident tank commander girl, short white hair, violet eyes, black and green tactical uniform, tank hatch and battlefield in background, sunset, cinematic rim lighting, portrait' },
    { id: 'd', seed: 73104, text: base + 'elite female pilot and tank commander, long black hair, red eyes, dark flight suit with green squadron markings, modern jet fighter in the sky and tank on the ground, dramatic dawn battlefield, cinematic composition' },
    { id: 'e', seed: 73105, text: base + 'anime girl tank commander, silver ponytail, green eyes, black military coat, standing on a tank turret, burning sunset sky, smoke, embers, dramatic hero shot' },
    { id: 'f', seed: 73106, text: base + 'beautiful female commander with long blonde hair and blue eyes, dark green military uniform, gloves, tactical map table and tank in background, warm sunset light, cinematic' },
];

async function generate(item) {
    const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(item.text)
        + `?width=1024&height=1024&seed=${item.seed}&enhance=true`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${item.id}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(path.join(OUT, `candidate-${item.id}.jpg`), buf);
    console.log(item.id, buf.length);
}

for (const item of prompts) {
    try { await generate(item); } catch (error) { console.error(error.message); }
}
