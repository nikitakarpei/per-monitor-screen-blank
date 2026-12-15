// Opens a draft PR that declares a new GNOME Shell major, so its checks say
// what the release breaks. Each later tag adds an empty commit to run them
// again. Reads MAJOR and TAG; see .github/workflows/gnome-releases.yml.

import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const BASE = 'main';
const METADATA_PATH = path.resolve(
    import.meta.dirname,
    '../assets/metadata.json',
);
const SHELL_VERSION_LIST = /("shell-version"\s*:\s*)\[[^\]]*\]/;

// Edits the list in place so the rest of the file keeps its formatting.
export function declareVersion(metadata, major) {
    const declared = JSON.parse(metadata)['shell-version'];
    if (declared.includes(major)) {
        return metadata;
    }
    const list = [...declared, major]
        .map((version) => JSON.stringify(version))
        .join(', ');
    return metadata.replace(SHELL_VERSION_LIST, `$1[${list}]`);
}

const description = (
    major,
) => `Declares GNOME Shell ${major} so that CI and the end-to-end tests run against it.

- Select **Approve workflows to run** to start the checks, again after each new tag.
- End-to-end tests on GNOME ${major} fail until its Fedora image ships that version.
- Merge after ${major}.0, once the checks pass.`;

export async function proposeRelease({ major, tag }, { git, gh, declare }) {
    const branch = `gnome-${major}-support`;
    const pulls = JSON.parse(
        await gh(
            'pr',
            'list',
            `--head=${branch}`,
            '--state=all',
            '--json=number,state,isCrossRepository',
        ),
        // A fork can use the same branch name.
    ).filter((pull) => !pull.isCrossRepository);
    const open = pulls.find((pull) => pull.state === 'OPEN');
    if (!open && pulls.length > 0) {
        console.log(
            `#${pulls[0].number} for GNOME ${major} was closed; leaving it so`,
        );
        return;
    }

    const remote = await git(
        'branch',
        '--remotes',
        '--list',
        `origin/${branch}`,
    );
    const pushed = remote.trim() !== '';
    await git(
        'switch',
        '--create',
        branch,
        pushed ? `origin/${branch}` : `origin/${BASE}`,
    );

    const marker = `(${tag})`;
    if (pushed) {
        const subjects = await git(
            'log',
            '--format=%s',
            `origin/${BASE}..HEAD`,
        );
        const known = subjects
            .split('\n')
            .some((subject) => subject.endsWith(marker));
        if (known && open) {
            console.log(`#${open.number} already has ${tag}`);
            return;
        }
        if (!known) {
            await git(
                'commit',
                '--allow-empty',
                `--message=chore(gnome): run the checks again ${marker}`,
            );
        }
    } else {
        await declare(major);
        await git(
            'commit',
            '--all',
            `--message=feat(gnome): support GNOME Shell ${major} ${marker}`,
        );
    }
    await git('push', 'origin', branch);

    if (!open) {
        await gh(
            'pr',
            'create',
            '--draft',
            `--base=${BASE}`,
            `--head=${branch}`,
            `--title=feat(gnome): support GNOME Shell ${major}`,
            `--body=${description(major)}`,
        );
    }
}

const runner =
    (command) =>
    async (...parameters) => {
        const { stdout } = await promisify(execFile)(command, parameters);
        return stdout;
    };

async function declare(major) {
    const metadata = await readFile(METADATA_PATH, 'utf8');
    await writeFile(METADATA_PATH, declareVersion(metadata, major));
}

function required(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is not set`);
    }
    return value;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await proposeRelease(
        { major: required('MAJOR'), tag: required('TAG') },
        { git: runner('git'), gh: runner('gh'), declare },
    );
}
