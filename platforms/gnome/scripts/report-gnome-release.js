// Records what a new GNOME Shell release does to the extension: one issue per
// major, and a comment each time there is something new to tell. Reads the
// results from the environment; see .github/workflows/gnome-releases.yml.

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify, stripVTControlCharacters } from 'node:util';

const LABEL = 'gnome-release';
// GitHub Actions is `app/github-actions` on issues, `github-actions` on comments.
const OWN_LOGINS = new Set(['app/github-actions', 'github-actions']);
const LOG_TAIL_LINES = 80;
const LOG_TAIL_CHARACTERS = 20_000;

const RESULTS = { success: 'pass', failure: '**fail**', skipped: 'not run' };

// Changes when there is something new to tell: a later tag, or an image that
// ships another Shell of this major than the one tested before.
export function markerFor({ tag, image, e2e }) {
    const tested = e2e.outcome === 'skipped' ? 'none' : image;
    return `<!-- gnome-release tag=${tag} image=${tested} -->`;
}

function logSection(title, { outcome, log }) {
    if (outcome !== 'failure') {
        return [];
    }
    const tail = stripVTControlCharacters(log)
        .trimEnd()
        .split('\n')
        .slice(-LOG_TAIL_LINES)
        .join('\n')
        .slice(-LOG_TAIL_CHARACTERS);
    return [
        `<details><summary>${title}</summary>`,
        '',
        '~~~~text',
        tail,
        '~~~~',
        '',
        '</details>',
        '',
    ];
}

export function renderReport(results) {
    const { tag, image, imports, e2e, runUrl } = results;
    let imageLine = image ? `ships ${image}` : 'could not be built';
    if (e2e.outcome === 'skipped') {
        imageLine += ', so the end-to-end tests cannot run yet';
    }
    return [
        markerFor(results),
        `### ${tag}`,
        '',
        `- Fedora image: ${imageLine}`,
        `- Shell module imports: ${RESULTS[imports.outcome]}`,
        `- End-to-end tests: ${RESULTS[e2e.outcome]}`,
        '',
        ...logSection('Import check output', imports),
        ...logSection('End-to-end output', e2e),
        `[Workflow run](${runUrl})`,
    ].join('\n');
}

export async function publishReport(results, gh) {
    const title = `GNOME ${results.major} support`;
    await gh(
        'label',
        'create',
        LABEL,
        '--force',
        '--description',
        'A GNOME Shell release the extension does not declare yet',
    );
    const issues = JSON.parse(
        await gh(
            'issue',
            'list',
            `--label=${LABEL}`,
            '--state=all',
            '--limit=100',
            '--json=number,title,author,body,comments',
        ),
    );
    const issue = issues.find(
        (candidate) =>
            candidate.title === title && OWN_LOGINS.has(candidate.author.login),
    );
    const report = renderReport(results);
    if (!issue) {
        const introduction = `GNOME Shell ${results.major} is on the way and \`shell-version\` in \`platforms/gnome/assets/metadata.json\` does not list it. Add it once the checks below pass on the final release.`;
        await gh(
            'issue',
            'create',
            `--title=${title}`,
            `--label=${LABEL}`,
            `--body=${introduction}\n\n${report}`,
        );
        return;
    }
    // Only our own words count: anyone can quote a marker in a comment.
    const reported = [issue, ...issue.comments]
        .filter(({ author }) => OWN_LOGINS.has(author.login))
        .some(({ body }) => body.includes(markerFor(results)));
    if (reported) {
        console.log(`nothing new to add to #${issue.number}`);
        return;
    }
    await gh('issue', 'comment', String(issue.number), `--body=${report}`);
}

async function gh(...parameters) {
    const { stdout } = await promisify(execFile)('gh', parameters);
    return stdout;
}

function required(name) {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is not set`);
    }
    return value;
}

async function checkResult(name) {
    const outcome = required(`${name}_OUTCOME`);
    const log =
        outcome === 'failure'
            ? await readFile(required(`${name}_LOG`), 'utf8')
            : '';
    return { outcome, log };
}

async function main() {
    await publishReport(
        {
            major: required('MAJOR'),
            tag: required('TAG'),
            // Empty when the image could not be built.
            image: process.env['IMAGE'] ?? '',
            imports: await checkResult('IMPORTS'),
            e2e: await checkResult('E2E'),
            runUrl: required('RUN_URL'),
        },
        gh,
    );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await main();
}
