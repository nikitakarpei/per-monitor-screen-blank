import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';

import { TestDesktop, middleOfMonitor } from '../harness/test-desktop';

const BOTH = ['Meta-0', 'Meta-1'];
const left = middleOfMonitor(0);
const right = middleOfMonitor(1);

describe('monitor reconfiguration', () => {
    let desktop: TestDesktop;

    beforeAll(async () => {
        desktop = await TestDesktop.start();
    });
    afterAll(async () => {
        await desktop.stop();
    });
    afterEach(async () => {
        await desktop.expectNoProblems();
    });

    it('survives unplugging the monitor under the pointer', async () => {
        await desktop.restAt(right);
        await desktop.layOutMonitors('Meta-0');
        await desktop.expectScreen({ monitorCount: 1, blankMonitors: [0] });
        await desktop.movePointer(left);
        await desktop.expectScreen({ blankMonitors: [] });
        await desktop.layOutMonitors(...BOTH);
    });

    it('keeps blanking after reconfigurations while the pointer moves', async () => {
        const layouts = [
            ['Meta-0'],
            BOTH,
            // The remaining monitor changes its index here.
            ['Meta-1'],
            BOTH,
            ['Meta-1', 'Meta-0'],
            BOTH,
        ];
        for (const layout of layouts) {
            await desktop.movePointer(right);
            await desktop.startJitter();
            await desktop.layOutMonitors(...layout);
            await delay(1000);
            await desktop.stopJitter();
            await desktop.expectScreen({ monitorCount: layout.length });
        }
        await desktop.restAt(left);
    });
});
