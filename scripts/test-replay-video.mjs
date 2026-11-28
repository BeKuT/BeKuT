import fs from 'fs';
import path from 'path';
import { renderReplayVideo } from '../replay-video.js';

const BASE = 'C:/Users/user/AppData/Local/Temp/opencode/wtmaps';
const mode = process.argv[2] === 'ground' ? 'ground' : 'air';
const missionFile = process.argv[3] || 'karpaty-mission.json';
const gameFile = process.argv[4] || '';
const mission = JSON.parse(fs.readFileSync(path.join(BASE, missionFile), 'utf8'));

const seen = new Set();
const players = [];
for (const unit of mission.units || []) {
    if (unit.domain !== 'air' || !unit.player) continue;
    const key = String(unit.player).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    players.push({
        nick: unit.player,
        name: unit.player,
        uid: unit.uid != null ? String(unit.uid) : key,
        team: unit.side === 'enemy' ? 2 : 1,
        vehicle: unit.vehicleName || unit.vehicle || '',
        unitId: unit.vehicle || '',
        unitType: unit.class === 'helicopter' ? 'helicopter' : 'aircraft',
        unitClass: unit.class || 'aircraft',
    });
}

const winners = players.filter(player => player.team === 1);
const losers = players.filter(player => player.team === 2);

const game = gameFile
    ? (JSON.parse(fs.readFileSync(path.join(BASE, gameFile), 'utf8')).game
        || JSON.parse(fs.readFileSync(path.join(BASE, gameFile), 'utf8')))
    : {
        sessionId: mission.meta?.replayHeader?.sessionIdHex || '8269755435899216000',
        map_name: 'Крымск',
        mission_mode: 'Захват #3',
        _partsCount: 19,
        match: {
            map_name: 'Крымск',
            mission_mode: 'Захват #3',
            winner_tag: 'TEST',
            loser_tag: 'ENEMY',
            draw: false,
            winning_team: { players: winners },
            losing_team: { players: losers },
        },
    };

const out = path.join(BASE, 'test-video-' + mode + '.mp4');
const started = Date.now();
let lastLog = 0;
const result = await renderReplayVideo({
    game,
    mode,
    tag: 'TEST',
    allySide: 'winners',
    mission,
    outputPath: out,
    onProgress(progress) {
        const now = Date.now();
        if (now - lastLog < 3000 && progress.phase !== 'done') return;
        lastLog = now;
        console.log(progress.phase, progress.percent ?? '', progress.frame ? progress.frame + '/' + progress.totalFrames : '');
    },
});
console.log('DONE', JSON.stringify(result), 'elapsed', ((Date.now() - started) / 1000).toFixed(1) + 's');
