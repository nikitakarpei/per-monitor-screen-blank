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

import {
    TestDesktop,
    IDLE_SECONDS,
    MONITOR_WIDTH,
    middleOfMonitor,
} from '../harness/test-desktop';

const left = middleOfMonitor(0);
const right = middleOfMonitor(1);
const nudged = (point: typeof left) => ({ x: point.x + 20, y: point.y });

describe('blanking idle monitors', () => {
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
    afterEach(async () => {
        await desktop.expectNoProblems();
    });

    it('blanks every monitor and hides the cursor after the idle timeout', async () => {
        await desktop.restAt(left);
    });

    it('wakes only the monitor the pointer moves on', async () => {
        await desktop.restAt(left);
        await desktop.movePointer(nudged(left));
        await desktop.expectScreen({
            blankMonitors: [1],
            cursorVisible: true,
        });

        await desktop.restAt(right);
        await desktop.movePointer(nudged(right));
        await desktop.expectScreen({
            blankMonitors: [0],
            cursorVisible: true,
        });
    });

    it('wakes the monitor the pointer enters', async () => {
        await desktop.restAt(left);
        await desktop.movePointer(right);
        await desktop.expectAwake(1);
        await desktop.expectScreen({ cursorVisible: true });
    });

    it('keeps the monitor the pointer leaves blank', async () => {
        await desktop.restAt(left);
        await desktop.movePointer(right);
        await desktop.expectScreen({ cursorVisible: true });
        const { blankMonitors } = await desktop.screen();
        expect(blankMonitors).toEqual([0]);
    });

    it('keeps the monitor blank when the pointer crosses the shared edge', async () => {
        await desktop.restAt({ x: MONITOR_WIDTH - 1, y: left.y });
        await desktop.movePointerBy(5, 0);
        await desktop.expectScreen({ cursorVisible: true });
        const { blankMonitors } = await desktop.screen();
        expect(blankMonitors).toEqual([0]);
    });

    it('lets the monitor the pointer leaves blank again when its timer is off under the pointer', async () => {
        await desktop.setGeneralSetting(
            'disable-auto-timer-on-pointer-monitor',
            'true',
        );
        try {
            await desktop.movePointer(left);
            await desktop.expectScreen({ blankMonitors: [1] });
            await desktop.movePointer(right);
            await desktop.expectAwake(1);
            await desktop.expectScreen({ blankMonitors: [0] });
        } finally {
            await desktop.setGeneralSetting(
                'disable-auto-timer-on-pointer-monitor',
                'false',
            );
        }
    });

    it('stays awake while the pointer keeps moving', async () => {
        await desktop.restAt(left);
        const until = Date.now() + (IDLE_SECONDS + 2) * 1000;
        while (Date.now() < until) {
            await desktop.movePointer(nudged(left));
            await delay(300);
            await desktop.movePointer(left);
            await delay(300);
        }
        await desktop.expectScreen({ blankMonitors: [1] });
    });

    it('counts pushing against a screen edge as activity', async () => {
        await desktop.restAt({ x: 0, y: left.y });
        await desktop.movePointerBy(-40, 0);
        await desktop.expectScreen({ blankMonitors: [1] });
    });

    it('removes the overlays and restores the cursor when disabled', async () => {
        await desktop.restAt(left);
        await desktop.disableExtension();
        await desktop.expectScreen({ blankMonitors: [], cursorVisible: true });
    });

    it('notices the first pointer movement after being enabled', async () => {
        await desktop.disableExtension();
        await desktop.movePointer(left);
        await desktop.enableExtension();
        await desktop.expectScreen({ blankMonitors: [0, 1] });
        await desktop.movePointer(right);
        await desktop.expectAwake(1);
    });
});
