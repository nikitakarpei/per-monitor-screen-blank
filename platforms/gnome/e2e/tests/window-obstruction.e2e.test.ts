import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { TestDesktop, middleOfMonitor } from '../harness/test-desktop';

const WINDOW_TITLE = 'obstruction-client';

describe('windows obstructing a blank monitor', () => {
    let desktop: TestDesktop;

    beforeAll(async () => {
        desktop = await TestDesktop.start();
    });
    afterAll(async () => {
        await desktop.stop();
    });
    beforeEach(async () => {
        await desktop.enableExtension();
    });

    it('disables unredirection while a window is maximized and restores it on minimize', async () => {
        await desktop.restAt(middleOfMonitor(0));
        await desktop.openWindow(WINDOW_TITLE);
        await desktop.focusWindow(WINDOW_TITLE);

        // Let the new window finish mapping, so that nothing but the
        // maximize itself can make the policy re-evaluate.
        await delay(3000);
        expect(await desktop.unredirectionChanges()).toEqual([]);
        await desktop.maximizeWindow(WINDOW_TITLE);
        await expect
            .poll(() => desktop.unredirectionChanges(), { timeout: 15_000 })
            .toEqual(['Disabling']);

        await desktop.minimizeWindow(WINDOW_TITLE);
        await expect
            .poll(() => desktop.unredirectionChanges(), { timeout: 15_000 })
            .toEqual(['Disabling', 'Enabling']);
        await desktop.expectNoProblems();
    });
});
