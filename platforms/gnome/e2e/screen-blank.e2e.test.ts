import { setTimeout as delay } from 'node:timers/promises';

import {
    afterAll,
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
} from 'vitest';

import { BlankingSession, middleOfMonitor } from './blanking-session';
import { IDLE_SECONDS } from './headless-shell';

const left = middleOfMonitor(0);
const right = middleOfMonitor(1);
const nudged = (point: typeof left) => ({ x: point.x + 20, y: point.y });

describe('blanking idle monitors', () => {
    let session: BlankingSession;

    beforeAll(async () => {
        session = await BlankingSession.start();
    });
    afterAll(async () => {
        await session.stop();
    });
    beforeEach(async () => {
        await session.enableExtension();
    });
    afterEach(async () => {
        await session.expectNoProblems();
    });

    it('blanks every monitor and hides the cursor after the idle timeout', async () => {
        await session.restAt(left);
    });

    it('wakes only the monitor the pointer moves on', async () => {
        await session.restAt(left);
        await session.movePointer(nudged(left));
        await session.expectScreen({
            blankMonitors: [1],
            cursorVisible: true,
        });

        await session.restAt(right);
        await session.movePointer(nudged(right));
        await session.expectScreen({
            blankMonitors: [0],
            cursorVisible: true,
        });
    });

    it('wakes the monitor the pointer enters', async () => {
        await session.restAt(left);
        await session.movePointer(right);
        await session.expectScreen({ blankMonitors: [], cursorVisible: true });
    });

    // Known bug, https://github.com/nikitakarpei/per-monitor-screen-blank/issues/10
    // Vitest reports this once it starts passing: then make it a plain `it`.
    it.fails('keeps the monitor the pointer leaves blank', async () => {
        await session.restAt(left);
        await session.movePointer(right);
        await session.expectScreen({ cursorVisible: true });
        const { blankMonitors } = await session.screen();
        expect(blankMonitors).toEqual([0]);
    });

    it('stays awake while the pointer keeps moving', async () => {
        await session.restAt(left);
        const until = Date.now() + (IDLE_SECONDS + 2) * 1000;
        while (Date.now() < until) {
            await session.movePointer(nudged(left));
            await delay(300);
            await session.movePointer(left);
            await delay(300);
        }
        await session.expectScreen({ blankMonitors: [1] });
    });

    it('counts pushing against a screen edge as activity', async () => {
        await session.restAt({ x: 0, y: left.y });
        await session.movePointerBy(-40, 0);
        await session.expectScreen({ blankMonitors: [1] });
    });

    it('removes the overlays and restores the cursor when disabled', async () => {
        await session.restAt(left);
        await session.disableExtension();
        await session.expectScreen({ blankMonitors: [], cursorVisible: true });
    });

    it('notices the first pointer movement after being enabled', async () => {
        await session.disableExtension();
        await session.movePointer(left);
        await session.enableExtension();
        await session.expectScreen({ blankMonitors: [0, 1] });
        await session.movePointer(right);
        await session.expectScreen({ blankMonitors: [] });
    });
});
