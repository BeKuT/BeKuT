// Small, pure helpers shared by the automatic replay poster and its tests.

export function replaySessionId(game) {
    return String(game?.sessionId ?? '').trim();
}

export function replayEndTime(game) {
    for (const value of [game?.endtime_unix, game?.timestamp, game?.starttime_unix]) {
        const timestamp = Number(value);
        if (Number.isFinite(timestamp) && timestamp > 0) return timestamp;
    }
    return 0;
}

export function selectFreshReplayGames(games, subscription, limit = 3) {
    const max = Math.max(0, Math.floor(Number(limit) || 0));
    if (!max || !Array.isArray(games)) return [];

    const seen = new Set(
        (Array.isArray(subscription?.seen) ? subscription.seen : [])
            .map(value => String(value ?? '').trim())
            .filter(Boolean)
    );
    const lastEndTs = Number(subscription?.lastEndTs) || 0;

    return games
        .filter(game => {
            const id = replaySessionId(game);
            return id && !seen.has(id) && replayEndTime(game) >= lastEndTs;
        })
        .sort((a, b) =>
            replayEndTime(a) - replayEndTime(b) ||
            replaySessionId(a).localeCompare(replaySessionId(b))
        )
        .slice(0, max);
}
