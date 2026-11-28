import fs from 'fs';

const file = 'C:/Users/user/AppData/Roaming/npm/node_modules/@railway/cli/bin/railway.exe';
const buf = fs.readFileSync(file);
console.log('binary MB', (buf.length / 1024 / 1024).toFixed(1));
const s = buf.toString('latin1');

const urls = new Set(s.match(/https?:\/\/[^\x00-\x20"'<>]+/g) || []);
console.log('--- URLs ---');
for (const u of urls) if (/railway|backboard/i.test(u)) console.log(u);

const envs = new Set(s.match(/RAILWAY_[A-Z0-9_]+/g) || []);
console.log('--- RAILWAY_* ---');
console.log([...envs].sort().join('\n'));

for (const needle of ['backboard.railway.com', 'backboard.railway.app', 'BACKBOARD', 'API_URL']) {
    let i = s.indexOf(needle);
    console.log('--- needle', needle, 'at', i, '---');
    if (i >= 0) console.log(s.slice(Math.max(0, i - 250), i + 350).replace(/[^\x20-\x7E]/g, '.'));
}
