import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TestDesktop } from '../harness/test-desktop';

describe('preferences', () => {
    let desktop: TestDesktop;

    beforeAll(async () => {
        desktop = await TestDesktop.start();
    });
    afterAll(async () => {
        await desktop.stop();
    });

    it('opens without errors', async () => {
        await desktop.openPreferences();
        await expect
            .poll(() => desktop.windowTitles(), { timeout: 30_000 })
            .toContain('Per-Monitor Screen Blank');
        await desktop.expectNoProblems();
    });
});
