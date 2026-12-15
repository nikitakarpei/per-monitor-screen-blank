import { afterEach, describe, expect, it, vi } from 'vitest';

import { undeclaredReleases } from './gnome-releases.js';

const DECLARED = ['49', '50', '51'];

afterEach(() => {
    vi.restoreAllMocks();
});

describe('undeclaredReleases', () => {
    it('finds nothing among releases of declared majors', () => {
        expect(undeclaredReleases(['51.2', '51.rc', '50.7'], DECLARED)).toEqual(
            [],
        );
    });

    it.each([
        [['52.alpha'], '52.alpha'],
        [['52.alpha', '52.beta'], '52.beta'],
        [['52.beta.1', '52.beta'], '52.beta.1'],
        [['52.rc', '52.beta.1'], '52.rc'],
        [['52.0', '52.rc'], '52.0'],
        [['52.2', '52.10', '52.9'], '52.10'],
    ])('takes the latest of %j', (tags, latest) => {
        expect(undeclaredReleases(tags, DECLARED)).toEqual([
            { major: 52, tag: latest },
        ]);
    });

    it('lists every undeclared major, oldest first', () => {
        expect(
            undeclaredReleases(['53.alpha', '52.1', '51.3'], DECLARED),
        ).toEqual([
            { major: 52, tag: '52.1' },
            { major: 53, tag: '53.alpha' },
        ]);
    });

    it('warns about a newer tag it cannot read, and no older one', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        undeclaredReleases(['52.0-real', '44.7-real', '51.0'], DECLARED);

        expect(warn.mock.calls).toEqual([
            ['skipped a tag of an unknown form: 52.0-real'],
        ]);
    });

    it('fails when no tag is a release', () => {
        expect(() => undeclaredReleases([], DECLARED)).toThrow(
            'no GNOME Shell',
        );
    });

    it('fails when nothing is declared', () => {
        expect(() => undeclaredReleases(['52.0'], [])).toThrow('shell-version');
    });
});
