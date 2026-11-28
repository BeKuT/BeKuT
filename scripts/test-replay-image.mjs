import assert from 'node:assert/strict';
import { renderReplayCardImage } from '../replay-image.js';
import { renderReplayMapPreview } from '../replay-video.js';

const game = {
    sessionId: 'test-replay-card',
    map_name: 'Крымск',
    starttime_unix: 1_700_000_000,
    endtime_unix: 1_700_000_900,
    match: {
        map_name: 'Крымск',
        mission_mode: 'Захват',
        starttime_unix: 1_700_000_000,
        endtime_unix: 1_700_000_900,
        winner_tag: '85mm',
        loser_tag: 'TEST',
        draw: false,
        winning_team: {
            players: [{
                nick: 'ReplayTest',
                team: 1,
                vehicle: 'T-80BVM',
                unitType: 'tank',
                kills: 2,
                deaths: 1,
                rating_delta: 12,
            }],
        },
        losing_team: {
            players: [{
                nick: 'ReplayEnemy',
                team: 2,
                vehicle: 'Leopard 2A5',
                unitType: 'tank',
                kills: 1,
                deaths: 2,
            }],
        },
    },
};

const card = await renderReplayCardImage({ game, allySide: 'winners' });
assert.ok(card?.buffer?.length > 0, 'card should render with rating_delta fallback');
assert.ok(['png', 'webp'].includes(card.ext), 'card should use a supported image format');

const preview = await renderReplayMapPreview({
    game,
    mode: 'ground',
    tag: '85mm',
    allySide: 'winners',
    mission: {
        meta: {
            replayHeader: { level: 'avg_berlin' },
            window: { t0: 0, t1: 60 },
            replayTicks: { tick0: 0, secPerTick: 1 },
        },
        units: [{
            uid: '101',
            domain: 'ground',
            groundTeam: 1,
            player: 'ReplayTest',
            vehicleName: 'ussr_t80bvm',
            x: [-500, 0, 500],
            y: [-500, 0, 500],
            z: [0, 0, 0],
            t0: 0,
            hz: 1,
        }, {
            uid: '202',
            domain: 'ground',
            groundTeam: 2,
            player: 'ReplayEnemy',
            vehicleName: 'germ_leopard_2a5',
            x: [1500, 1800, 2200],
            y: [1000, 1200, 1600],
            z: [0, 0, 0],
            t0: 1,
            hz: 1,
        }],
        events: [],
    },
});
assert.ok(preview?.length > 0, 'map preview should render from parsed replay tracks');

console.log('Replay card rendering test passed.');
