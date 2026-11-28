import assert from 'node:assert/strict';
import { replayEndTime, replaySessionId, selectFreshReplayGames } from '../wrpl/replay-auto.js';

const games = [
    { sessionId: 'seen', endtime_unix: 140 },
    { sessionId: 'too-old', endtime_unix: 99 },
    { sessionId: 'later', endtime_unix: 130 },
    { sessionId: 'first', timestamp: 120 },
    { sessionId: 12, starttime_unix: 125 },
    { sessionId: '', endtime_unix: 150 },
];

assert.equal(replaySessionId({ sessionId: 12 }), '12');
assert.equal(replaySessionId({ sessionId: '  abc  ' }), 'abc');
assert.equal(replayEndTime({ timestamp: 125 }), 125);
assert.equal(replayEndTime({ endtime_unix: 'invalid' }), 0);

assert.deepEqual(
    selectFreshReplayGames(games, { seen: ['seen'], lastEndTs: 100 }, 2)
        .map(replaySessionId),
    ['first', '12']
);
assert.deepEqual(
    selectFreshReplayGames(games, { seen: [], lastEndTs: 100 }, 10)
        .map(replaySessionId),
    ['first', '12', 'later', 'seen']
);
assert.deepEqual(selectFreshReplayGames(games, { seen: [], lastEndTs: 100 }, 0), []);

console.log('Replay auto selection tests passed.');
