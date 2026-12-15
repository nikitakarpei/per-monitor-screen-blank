// Lists the GNOME Shell majors that are newer than any metadata.json declares,
// each with its latest tag. Writes them to GITHUB_OUTPUT when it is set.

import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TAGS_URL =
    'https://gitlab.gnome.org/api/v4/projects/GNOME%2Fgnome-shell/repository/tags?per_page=100';

// 52.alpha < 52.beta < 52.beta.1 < 52.rc < 52.0 < 52.1
const RELEASE_TAG = /^(\d+)\.(alpha|beta|rc|\d+)(?:\.(\d+))?$/;
const PRERELEASE_RANK = { alpha: -3, beta: -2, rc: -1 };

export function parseTag(name) {
    const match = RELEASE_TAG.exec(name);
    if (!match) {
        return;
    }
    const [, major, stage, respin = '0'] = match;
    return {
        tag: name,
        major: Number(major),
        rank: [PRERELEASE_RANK[stage] ?? Number(stage), Number(respin)],
    };
}

const isLater = ([stage, respin], [otherStage, otherRespin]) =>
    stage === otherStage ? respin > otherRespin : stage > otherStage;

// The latest release of each major among the tags, oldest major first.
function latestOfEachMajor(releases) {
    const latest = new Map();
    for (const release of releases) {
        const known = latest.get(release.major);
        if (!known || isLater(release.rank, known.rank)) {
            latest.set(release.major, release);
        }
    }
    return [...latest.values()].sort((one, other) => one.major - other.major);
}

export function latestTagOf(major, tagNames) {
    const releases = tagNames.map(parseTag).filter(Boolean);
    return latestOfEachMajor(releases).find(
        (release) => release.major === major,
    )?.tag;
}

export async function fetchTagNames() {
    const response = await fetch(TAGS_URL);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${TAGS_URL}`);
    }
    const tags = await response.json();
    return tags.map(({ name }) => name);
}

export function undeclaredReleases(tagNames, declaredVersions) {
    const newestDeclared = Math.max(...declaredVersions.map(Number));
    if (!Number.isInteger(newestDeclared)) {
        throw new TypeError('metadata.json declares no usable shell-version');
    }
    const releases = tagNames.map((name) => {
        const release = parseTag(name);
        if (!release && Number.parseInt(name, 10) > newestDeclared) {
            console.warn(`skipped a tag of an unknown form: ${name}`);
        }
        return release;
    });
    // Recognising nothing means the check is broken, not that nothing is new.
    if (!releases.some(Boolean)) {
        throw new Error('no GNOME Shell release among the tags');
    }
    const newer = releases.filter(
        (release) => release && release.major > newestDeclared,
    );
    return latestOfEachMajor(newer).map(({ major, tag }) => ({ major, tag }));
}

async function main() {
    const metadata = JSON.parse(
        await readFile(
            path.resolve(import.meta.dirname, '../assets/metadata.json'),
            'utf8',
        ),
    );
    const releases = undeclaredReleases(
        await fetchTagNames(),
        metadata['shell-version'],
    );
    const output = `releases=${JSON.stringify(releases)}`;
    console.log(output);
    if (process.env['GITHUB_OUTPUT']) {
        await appendFile(process.env['GITHUB_OUTPUT'], `${output}\n`);
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await main();
}
