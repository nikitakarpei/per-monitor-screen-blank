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

        // Without this wait, the mapping re-evaluates the policy by accident.
        await delay(3000);
        // The Shell makes unredirection calls too, so compare only new ones.
        const callsBefore = await desktop.unredirectCalls();
        const callsSince = async (): Promise<string[]> => {
            const calls = await desktop.unredirectCalls();
            return calls.slice(callsBefore.length);
        };

        await desktop.maximizeWindow(WINDOW_TITLE);
        await expect
            .poll(callsSince, { timeout: 15_000 })
            .toEqual(['disable_unredirect']);

        await desktop.minimizeWindow(WINDOW_TITLE);
        await expect
            .poll(callsSince, { timeout: 15_000 })
            .toEqual(['disable_unredirect', 'enable_unredirect']);
        await desktop.expectNoProblems();
    });
});
