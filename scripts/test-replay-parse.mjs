import path from 'path';
import { renderReplayVideo } from '../replay-video.js';

const BASE = 'C:/Users/user/AppData/Local/Temp/opencode/wtmaps';
const mode = process.argv[2] === 'air' ? 'air' : 'ground';

const game = {
    sessionId: '8269755435899216000',
    map_name: 'Крымск',
    mission_mode: 'Захват #3',
    _partsCount: 19,
    match: {
        map_name: 'Крымск',
        mission_mode: 'Захват #3',
        winner_tag: 'TEST',
        loser_tag: 'ENEMY',
        draw: false,
        winning_team: { players: [] },
        losing_team: { players: [] },
    },
};

const out = path.join(BASE, 'test-video-real-' + mode + '.mp4');
const started = Date.now();
let lastLog = 0;
const result = await renderReplayVideo({
    game,
    mode,
    tag: 'TEST',
    allySide: 'winners',
    outputPath: out,
    onProgress(progress) {
        const now = Date.now();
        if (now - lastLog < 3000 && progress.phase !== 'done') return;
        lastLog = now;
        console.log(progress.phase, progress.percent ?? '', progress.frame ? progress.frame + '/' + progress.totalFrames : '', progress.note || '');
    },
});
console.log('DONE', JSON.stringify(result), 'elapsed', ((Date.now() - started) / 1000).toFixed(1) + 's');
