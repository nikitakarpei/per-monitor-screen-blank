import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BlankingSession } from '../harness/blanking-session';

describe('preferences', () => {
    let session: BlankingSession;

    beforeAll(async () => {
        session = await BlankingSession.start();
    });
    afterAll(async () => {
        await session.stop();
    });

    it('opens without errors', async () => {
        await session.openPreferences();
        await expect
            .poll(() => session.windowTitles(), { timeout: 30_000 })
            .toContain('Per-Monitor Screen Blank');
        await session.expectNoProblems();
    });
});
