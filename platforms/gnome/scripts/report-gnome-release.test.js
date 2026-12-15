import { describe, expect, it, vi } from 'vitest';

import {
    markerFor,
    publishReport,
    renderReport,
} from './report-gnome-release.js';

const UNTESTABLE = {
    major: '52',
    tag: '52.alpha',
    image: 'GNOME Shell 51.2',
    imports: { outcome: 'success', log: '' },
    e2e: { outcome: 'skipped', log: '' },
    runUrl: 'https://example.invalid/run',
};
const TESTED = {
    ...UNTESTABLE,
    tag: '52.beta',
    image: 'GNOME Shell 52.beta',
    e2e: { outcome: 'failure', log: '\u001B[31mexpected blank\u001B[39m\n' },
};

const BOT_ISSUE = {
    number: 7,
    title: 'GNOME 52 support',
    author: { login: 'app/github-actions' },
    body: markerFor(UNTESTABLE),
    comments: [],
};

async function published(results, issues) {
    const gh = vi.fn(async (...parameters) =>
        parameters[1] === 'list' ? JSON.stringify(issues) : '',
    );
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await publishReport(results, gh);
    return gh.mock.calls.filter(([, action]) =>
        ['create', 'comment'].includes(action),
    );
}

const writes = async (results, issues) => {
    const calls = await published(results, issues);
    return calls.filter(([noun]) => noun === 'issue').map(([, verb]) => verb);
};

describe('publishReport', () => {
    it('opens an issue for a major it has not reported', async () => {
        expect(await writes(UNTESTABLE, [])).toEqual(['create']);
    });

    it('says nothing when there is nothing new', async () => {
        expect(await writes(UNTESTABLE, [BOT_ISSUE])).toEqual([]);
    });

    it('ignores an image update that still lacks the new major', async () => {
        const updated = { ...UNTESTABLE, image: 'GNOME Shell 51.3' };

        expect(await writes(updated, [BOT_ISSUE])).toEqual([]);
    });

    it('comments on a later tag', async () => {
        expect(await writes(TESTED, [BOT_ISSUE])).toEqual(['comment']);
    });

    it('comments once the image can run the tests', async () => {
        const testable = {
            ...UNTESTABLE,
            image: 'GNOME Shell 52.alpha',
            e2e: { outcome: 'success', log: '' },
        };

        expect(await writes(testable, [BOT_ISSUE])).toEqual(['comment']);
    });

    it('is not silenced by a marker someone else wrote', async () => {
        const quoted = {
            author: { login: 'stranger' },
            body: markerFor(TESTED),
        };

        expect(
            await writes(TESTED, [{ ...BOT_ISSUE, comments: [quoted] }]),
        ).toEqual(['comment']);
    });

    it('does not adopt an issue someone else opened', async () => {
        const theirs = { ...BOT_ISSUE, author: { login: 'stranger' } };

        expect(await writes(UNTESTABLE, [theirs])).toEqual(['create']);
    });
});

describe('renderReport', () => {
    it('explains why the tests did not run', () => {
        expect(renderReport(UNTESTABLE)).toContain(
            'ships GNOME Shell 51.2, so the end-to-end tests cannot run yet',
        );
    });

    it('quotes the output of a failed check without colour codes', () => {
        const report = renderReport(TESTED);

        expect(report).toContain('End-to-end tests: **fail**');
        expect(report).toContain('~~~~text\nexpected blank\n~~~~');
    });
});
