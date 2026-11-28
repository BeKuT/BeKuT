// ============================================================
// ticket-dossier-image.js — PNG-карточка «Досье» для тикета.
// Рисуется в памяти и отправляется в Discord как вложение.
// На диск ничего не сохраняется.
// ============================================================
import { loadCanvas, roundRect, fitText, font } from './regiment-image.js';

const fmt = (n) => {
    const value = Number(n);
    return Number.isFinite(value) ? Math.floor(value).toLocaleString('ru-RU') : '0';
};

const ratio = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n.toFixed(2) : '—';
};

/**
 * Рисует карточку досье игрока.
 * data: { profile, clan, regiment, totals, modes, userstat, kd, kb, winrate }
 * Возвращает Buffer PNG или null, если canvas недоступен.
 */
export async function renderTicketDossierImage(data) {
    const lib = await loadCanvas();
    if (!lib) return null;
    const { createCanvas } = lib;

    const W = 960;
    const PAD = 40;
    const GAP = 18;
    const CARD_W = (W - PAD * 2 - GAP * 3) / 4;
    const CARD_H = 128;

    const stats = [
        { label: 'БОЁВ', value: fmt(data.totals.battles), accent: '#ffffff' },
        {
            label: 'ПОБЕД',
            value: fmt(data.totals.victories),
            sub: data.winrate == null ? '' : `Винрейт ${data.winrate.toFixed(1)}%`,
            accent: '#57F287',
        },
        { label: 'КИЛОВ', value: fmt(data.totals.kills), accent: '#FF6B6B' },
        { label: 'ВРЕМЯ В БОЮ', value: `${(Number(data.totals.timePlayed || 0) / 3600).toFixed(1)} ч`, accent: '#FEE75C' },
        { label: 'К/Д', value: ratio(data.kd), accent: '#B57BFF' },
        { label: 'К/Б', value: ratio(data.kb), accent: '#B57BFF' },
        {
            label: data.userstat ? 'СМЕРТЕЙ' : 'РЕСПАВНОВ',
            value: fmt(data.userstat ? data.userstat.deaths : data.totals.respawns),
            accent: '#FF8C69',
        },
        {
            label: 'PVP',
            value: fmt(data.totals.pvpBattles),
            sub: `${fmt(data.totals.pvpVictories)} побед`,
            accent: '#5865F2',
        },
    ];

    const modeRows = (data.modes || []).slice(0, 6);
    const statsRows = Math.ceil(stats.length / 4);
    const statsH = statsRows * CARD_H + (statsRows - 1) * GAP;
    const modesTitleH = modeRows.length ? 52 : 0;
    const modeRowH = 36;
    const modesH = modeRows.length ? modeRows.length * modeRowH + 18 : 0;
    const headerH = 150;
    const footerH = 54;
    const H = PAD + headerH + statsH + 30 + modesTitleH + modesH + footerH;

    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    // ---- фон ----
    ctx.fillStyle = '#1e1f22';
    ctx.fillRect(0, 0, W, H);

    const gradient = ctx.createLinearGradient(0, 0, W, 0);
    gradient.addColorStop(0, 'rgba(88, 101, 242, 0.24)');
    gradient.addColorStop(0.55, 'rgba(88, 101, 242, 0.05)');
    gradient.addColorStop(1, 'rgba(88, 101, 242, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, PAD + headerH);

    // ---- шапка ----
    ctx.fillStyle = '#5865F2';
    roundRect(ctx, PAD, PAD, W - PAD * 2, 6, 3);
    ctx.fill();

    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';

    ctx.font = font(15, true);
    ctx.fillStyle = '#8b93a7';
    ctx.fillText('ДОСЬЕ ИГРОКА', PAD, PAD + 26);

    const nick = String(data.profile?.nick || 'Неизвестно');
    let nickSize = 42;
    ctx.font = font(nickSize, true);
    while (nickSize > 22 && ctx.measureText(nick).width > W - PAD * 2) {
        nickSize -= 2;
        ctx.font = font(nickSize, true);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillText(nick, PAD, PAD + 52);

    const meta = `ID ${data.profile?.userid || '—'}   •   ${data.clan || 'Нигде не состоит'}   •   Заявка в ${data.regiment?.label || '85mm'}`;
    ctx.font = font(17);
    ctx.fillStyle = '#b5bac1';
    ctx.fillText(fitText(ctx, meta, W - PAD * 2), PAD, PAD + 106);

    // ---- карточки со статистикой ----
    const statsTop = PAD + headerH + 4;
    stats.forEach((stat, index) => {
        const col = index % 4;
        const row = Math.floor(index / 4);
        const x = PAD + col * (CARD_W + GAP);
        const y = statsTop + row * (CARD_H + GAP);

        ctx.fillStyle = '#26282c';
        roundRect(ctx, x, y, CARD_W, CARD_H, 12);
        ctx.fill();

        ctx.fillStyle = stat.accent;
        roundRect(ctx, x, y + 16, 4, CARD_H - 32, 2);
        ctx.fill();

        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        ctx.font = font(13, true);
        ctx.fillStyle = '#8b93a7';
        ctx.fillText(stat.label, x + 18, y + 18);

        ctx.font = font(30, true);
        ctx.fillStyle = stat.accent;
        ctx.fillText(fitText(ctx, String(stat.value), CARD_W - 36), x + 18, y + 42);

        if (stat.sub) {
            ctx.font = font(14);
            ctx.fillStyle = '#b5bac1';
            ctx.fillText(fitText(ctx, stat.sub, CARD_W - 36), x + 18, y + 86);
        }
    });

    // ---- режимы ----
    let modeY = statsTop + statsH + 30;
    if (modeRows.length) {
        ctx.font = font(16, true);
        ctx.fillStyle = '#8b93a7';
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        ctx.fillText('ПО РЕЖИМАМ', PAD, modeY);
        modeY += 30;

        modeRows.forEach((row, index) => {
            const y = modeY + index * modeRowH;
            if (index % 2 === 0) {
                ctx.fillStyle = '#26282c';
                roundRect(ctx, PAD, y - 3, W - PAD * 2, modeRowH - 4, 8);
                ctx.fill();
            }

            ctx.textBaseline = 'middle';
            ctx.textAlign = 'left';
            ctx.font = font(16, true);
            ctx.fillStyle = '#ffffff';
            ctx.fillText(
                fitText(ctx, `${row.mode} · ${row.difficulty}`, 320),
                PAD + 12,
                y + modeRowH / 2 - 1
            );

            const rowKd = row.respawns > 0 ? row.kills / row.respawns : null;
            const rowKb = row.battles > 0 ? row.kills / row.battles : null;
            const right = `${fmt(row.battles)} боёв   •   ${fmt(row.kills)} килов   •   К/Д ${ratio(rowKd)}   •   К/Б ${ratio(rowKb)}`;
            ctx.textAlign = 'right';
            ctx.font = font(14);
            ctx.fillStyle = '#b5bac1';
            ctx.fillText(right, W - PAD - 12, y + modeRowH / 2 - 1);
        });
    }

    // ---- футер ----
    ctx.font = font(14);
    ctx.fillStyle = '#6d6f78';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    ctx.fillText('Данные: WTApi • StatShark', PAD, H - 20);
    ctx.textAlign = 'right';
    ctx.fillText(new Date().toLocaleDateString('ru-RU'), W - PAD, H - 20);

    return canvas.toBuffer('image/png');
}
