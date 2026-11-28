// Декодер Dagor BLK (DataBlock) в форматах FAT (0x01) и FAT_ZSTD (0x02).
// Порт из seshb0y/Bots (src/sqb/blk.ts), MIT.
// Нужен именно для блока результатов .wrpl: вендорный парсер теряет строки,
// закодированные ссылкой на таблицу имён (например userId игроков).
import * as zlib from 'zlib';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
let fzstd = null;
function zstdDecompress(input) {
    if (process.env.BLK_FORCE_FZSTD !== '1' && typeof zlib.zstdDecompressSync === 'function') {
        return Buffer.from(zlib.zstdDecompressSync(input));
    }
    if (!fzstd) {
        try { fzstd = require('fzstd'); } catch { fzstd = null; }
    }
    if (!fzstd) throw new Error('BLK: нет декодера zstd');
    return Buffer.from(fzstd.decompress(input));
}

export function parseBlk(input) {
    if (!input || input.length === 0) throw new Error('BLK: пустой буфер');
    if (input[0] === 0x01) return parseFat(Buffer.from(input.subarray(1)));
    if (input[0] === 0x02) {
        const len = (input[1] << 16) | (input[2] << 8) | input[3];
        const out = zstdDecompress(input.subarray(4, 4 + len));
        if (out[0] !== 0x01) throw new Error('BLK FAT_ZSTD: внутри не FAT');
        return parseFat(out.subarray(1));
    }
    throw new Error(`BLK: неподдерживаемый формат 0x${input[0].toString(16)}`);
}

function parseFat(buf) {
    let p = 0;
    const uleb = () => {
        let val = 0, shift = 0;
        for (;;) {
            if (p >= buf.length) throw new Error('BLK: обрыв uleb128');
            const b = buf[p++];
            val += (b & 0x7f) * 2 ** shift;
            if ((b & 0x80) === 0) return val;
            shift += 7;
        }
    };

    uleb(); // число имён, совпадает с длиной списка ниже
    const namesSize = uleb();
    const names = buf.subarray(p, p + namesSize).toString('utf8').split('\0').slice(0, -1);
    p += namesSize;

    const blocksCount = uleb();
    const paramsCount = uleb();
    const dataSize = uleb();
    const data = buf.subarray(p, p + dataSize);
    p += dataSize;
    const info = buf.subarray(p, p + paramsCount * 8);
    p += paramsCount * 8;

    const blocks = [];
    for (let i = 0; i < blocksCount; i++) {
        const nameId = uleb();
        const params = uleb();
        const children = uleb();
        const first = children > 0 ? uleb() : 0;
        blocks.push({ name: nameId === 0 ? 'root' : names[nameId - 1], params, children, first });
    }

    const f32 = (off, n) => Array.from({ length: n }, (_, i) => data.readFloatLE(off + i * 4));
    const i32 = (off, n) => Array.from({ length: n }, (_, i) => data.readInt32LE(off + i * 4));

    const readParam = (idx) => {
        const c = idx * 8;
        const name = names[info[c] | (info[c + 1] << 8) | (info[c + 2] << 16)];
        const type = info[c + 3];
        const raw = info.readUInt32LE(c + 4);
        switch (type) {
            case 0x01: {
                // Строка: либо ссылка на таблицу имён (старший бит), либо смещение в data.
                if (raw & 0x80000000) return [name, names[raw & 0x7fffffff]];
                const end = data.indexOf(0, raw);
                return [name, data.subarray(raw, end).toString('utf8')];
            }
            case 0x02: return [name, info.readInt32LE(c + 4)];
            case 0x03: return [name, info.readFloatLE(c + 4)];
            case 0x04: return [name, f32(raw, 2)];
            case 0x05: return [name, f32(raw, 3)];
            case 0x06: return [name, f32(raw, 4)];
            case 0x07: return [name, i32(raw, 2)];
            case 0x08: return [name, i32(raw, 3)];
            case 0x09: return [name, raw !== 0];
            case 0x0a: return [name, [info[c + 4], info[c + 5], info[c + 6], info[c + 7]]];
            case 0x0b: return [name, [0, 1, 2, 3].map((r) => f32(raw + r * 12, 3))];
            case 0x0c: return [name, data.readBigInt64LE(raw)];
            case 0x0d: return [name, i32(raw, 4)];
            default: throw new Error(`BLK: неизвестный тип параметра 0x${type.toString(16)}`);
        }
    };

    // Параметры идут подряд по блокам в порядке блоков.
    const firstParam = [];
    let acc = 0;
    for (const b of blocks) { firstParam.push(acc); acc += b.params; }

    // Повторяющиеся ключи (player, player, ...) превращаются в массив.
    // dupes отличает такой массив от значения-вектора (Point3 тоже массив).
    const dupes = new WeakSet();
    const put = (obj, key, value) => {
        const cur = obj[key];
        if (cur === undefined) obj[key] = value;
        else if (Array.isArray(cur) && dupes.has(cur)) cur.push(value);
        else { const arr = [cur, value]; dupes.add(arr); obj[key] = arr; }
    };

    const build = (i) => {
        const obj = {};
        const b = blocks[i];
        for (let j = 0; j < b.params; j++) put(obj, ...readParam(firstParam[i] + j));
        for (let ch = b.first; ch < b.first + b.children; ch++) put(obj, blocks[ch].name, build(ch));
        return obj;
    };

    return build(0);
}
