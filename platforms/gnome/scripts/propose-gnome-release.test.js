import { describe, expect, it, vi } from 'vitest';

import { declareVersion, proposeRelease } from './propose-gnome-release.js';

const RELEASE = { major: '52', tag: '52.beta' };
const OPEN = { number: 7, state: 'OPEN', isCrossRepository: false };

async function propose({ pulls = [], pushed = false, subjects = '' } = {}) {
    const calls = [];
    const git = async (...parameters) => {
        calls.push(`git ${parameters.slice(0, 2).join(' ')}`);
        if (parameters[0] === 'branch') {
            return pushed ? '  origin/gnome-52-support\n' : '';
        }
        return parameters[0] === 'log' ? subjects : '';
    };
    const gh = async (...parameters) => {
        calls.push(`gh ${parameters.slice(0, 2).join(' ')}`);
        return parameters[1] === 'list' ? JSON.stringify(pulls) : '';
    };
    const declare = vi.fn();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await proposeRelease(RELEASE, { git, gh, declare });
    return {
        declared: declare.mock.calls.length > 0,
        written: calls.filter((call) =>
            /git commit|git push|gh pr create/.test(call),
        ),
    };
}

describe('proposeRelease', () => {
    it('opens a PR that declares a new major', async () => {
        expect(await propose()).toEqual({
            declared: true,
            written: ['git commit --all', 'git push origin', 'gh pr create'],
        });
    });

    it('runs the checks again on a later tag', async () => {
        const later = await propose({
            pulls: [OPEN],
            pushed: true,
            subjects: 'feat(gnome): support GNOME Shell 52 (52.alpha)\n',
        });

        expect(later).toEqual({
            declared: false,
            written: ['git commit --allow-empty', 'git push origin'],
        });
    });

    it('leaves a PR that already has the tag alone', async () => {
        const same = await propose({
            pulls: [OPEN],
            pushed: true,
            subjects: 'chore(gnome): run the checks again (52.beta)\n',
        });

        expect(same.written).toEqual([]);
    });

    it('opens the PR for a branch that was pushed without one', async () => {
        const orphan = await propose({
            pushed: true,
            subjects: 'feat(gnome): support GNOME Shell 52 (52.beta)\n',
        });

        expect(orphan.written).toEqual(['git push origin', 'gh pr create']);
    });

    it('does not reopen a PR that was closed', async () => {
        const closed = { ...OPEN, state: 'CLOSED' };

        expect((await propose({ pulls: [closed] })).written).toEqual([]);
    });

    it('ignores a PR from a fork with the same branch name', async () => {
        const fork = { ...OPEN, isCrossRepository: true };

        expect((await propose({ pulls: [fork] })).written).toContain(
            'gh pr create',
        );
    });
});

describe('declareVersion', () => {
    const metadata = '{\n    "uuid": "a",\n    "shell-version": ["51"]\n}\n';

    it('adds the major and keeps the formatting', () => {
        expect(declareVersion(metadata, '52')).toBe(
            '{\n    "uuid": "a",\n    "shell-version": ["51", "52"]\n}\n',
        );
    });

    it('changes nothing for a declared major', () => {
        expect(declareVersion(metadata, '51')).toBe(metadata);
    });
});
