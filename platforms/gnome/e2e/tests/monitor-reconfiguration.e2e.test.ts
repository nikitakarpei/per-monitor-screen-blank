import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';

import { BlankingSession, middleOfMonitor } from '../harness/blanking-session';

const BOTH = ['Meta-0', 'Meta-1'];
const left = middleOfMonitor(0);
const right = middleOfMonitor(1);

describe('monitor reconfiguration', () => {
    let session: BlankingSession;

    beforeAll(async () => {
        session = await BlankingSession.start();
    });
    afterAll(async () => {
        await session.stop();
    });
    afterEach(async () => {
        await session.expectNoProblems();
    });

    it('survives unplugging the monitor under the pointer', async () => {
        await session.restAt(right);
        await session.layOutMonitors('Meta-0');
        await session.expectScreen({ monitorCount: 1, blankMonitors: [0] });
        await session.movePointer(left);
        await session.expectScreen({ blankMonitors: [] });
        await session.layOutMonitors(...BOTH);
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
            await session.movePointer(right);
            await session.startJitter();
            await session.layOutMonitors(...layout);
            await delay(1000);
            await session.stopJitter();
            await session.expectScreen({ monitorCount: layout.length });
        }
        await session.restAt(left);
    });
});
