import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

function extractBlock(source, marker) {
    const start = source.indexOf(marker);
    if (start < 0) throw new Error(`marker not found: ${marker}`);
    const open = source.indexOf('{', start);
    let depth = 0;
    let inString = null;
    let escape = false;
    for (let i = open; i < source.length; i += 1) {
        const ch = source[i];
        if (inString) {
            if (escape) {
                escape = false;
            } else if (ch === '\\') {
                escape = true;
            } else if (ch === inString) {
                inString = null;
            }
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
            inString = ch;
            continue;
        }
        if (ch === '{') depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open, i + 1);
        }
    }
    throw new Error(`unbalanced block: ${marker}`);
}

const extraRaw = extractBlock(html, 'const EXTRA_DICTS =');
const enRaw = extractBlock(html, 'const EN =');

const extra = (new Function(`return (${extraRaw})`))();
const en = (new Function(`return (${enRaw})`))();

const out = { en };
for (const [lang, dict] of Object.entries(extra)) out[lang] = dict;

const target = 'C:/Users/user/AppData/Local/Temp/opencode/manual-dicts.json';
fs.writeFileSync(target, JSON.stringify(out, null, 2), 'utf8');
console.log(target);
console.log(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Object.keys(v).length])));
