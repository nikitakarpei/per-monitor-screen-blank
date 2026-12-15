// Fails when the built extension imports a GNOME Shell module that a GNOME
// version does not ship. Checks the versions declared in metadata.json, or the
// gnome-shell git refs given as arguments (for example: main). A declared
// version with no stable branch yet is checked at its latest tag.
//
// Catches removed or moved modules only, not removed members or signals.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

import { fetchTagNames, latestTagOf } from './gnome-releases.js';

const GNOME_PLATFORM_ROOT = path.resolve(import.meta.dirname, '..');
const UPSTREAM = 'https://raw.githubusercontent.com/GNOME/gnome-shell';

// The extension runs in two processes, and each can load only its own modules.
const SIDES = [
    {
        entry: 'extension.js',
        resourceList: 'js/js-resources.gresource.xml',
    },
    {
        entry: 'prefs.js',
        resourceList:
            'js/dbusServices/org.gnome.Shell.Extensions.src.gresource.xml',
    },
];

export function importsOf(source) {
    return ts
        .preProcessFile(source, true, true)
        .importedFiles.map(({ fileName }) => fileName);
}

export function resourcesListedIn(gresourceXml) {
    const uncommented = gresourceXml.replaceAll(/<!--[\s\S]*?-->/g, '');
    const groups = uncommented.matchAll(
        /<gresource\s+prefix="([^"]+)"\s*>([\s\S]*?)<\/gresource>/g,
    );
    return [...groups].flatMap(([, prefix, body]) =>
        [...body.matchAll(/<file(\s[^>]*)?>([^<]+)<\/file>/g)].map(
            ([, attributes, file]) => {
                const alias = attributes?.match(/\balias="([^"]+)"/)?.[1];
                return `resource://${prefix}/${alias ?? file.trim()}`;
            },
        ),
    );
}

// Maps each resource:// import that one process loads to the files importing it.
export async function resourceImportsReachableFrom(entry, readModule) {
    const importers = new Map();
    const reached = new Set([entry]);
    // A Set also visits the items added while it is being iterated.
    for (const file of reached) {
        for (const imported of importsOf(await readModule(file))) {
            if (imported.startsWith('resource://')) {
                importers.set(imported, [
                    ...(importers.get(imported) ?? []),
                    file,
                ]);
            } else if (imported.startsWith('.')) {
                reached.add(
                    path.posix.join(path.posix.dirname(file), imported),
                );
            }
        }
    }
    // Finding nothing means the check is broken, not that the build is fine.
    if (importers.size === 0) {
        throw new Error(`no resource:// imports reachable from ${entry}`);
    }
    return importers;
}

export async function checkImports(readModule, listResources) {
    return Promise.all(
        SIDES.map(async ({ entry, resourceList }) => {
            const importers = await resourceImportsReachableFrom(
                entry,
                readModule,
            );
            const shipped = new Set(await listResources(resourceList));
            return {
                entry,
                checked: importers.size,
                missing: [...importers].filter(
                    ([resource]) => !shipped.has(resource),
                ),
            };
        }),
    );
}

export function refsToCheck(requestedRefs, declaredVersions) {
    const refs =
        requestedRefs.length > 0
            ? requestedRefs
            : declaredVersions.map((version) => `gnome-${version}`);
    if (refs.length === 0) {
        throw new Error('metadata.json declares no shell-version to check');
    }
    return refs;
}

// Upstream branches gnome-N only around the final release of N.
export async function publishedRef(ref, { hasRef, listTags }) {
    const version = ref.match(/^gnome-(\d+)$/)?.[1];
    if (!version || (await hasRef(ref))) {
        return ref;
    }
    const tag = latestTagOf(Number(version), await listTags());
    if (!tag) {
        throw new Error(`GNOME Shell ${version} has no branch and no tag`);
    }
    console.warn(`no ${ref} branch upstream yet; checking the ${tag} tag`);
    return tag;
}

async function hasUpstreamRef(ref) {
    const url = `${UPSTREAM}/${ref}/${SIDES[0].resourceList}`;
    const response = await fetch(url, { method: 'HEAD' });
    if (!response.ok && response.status !== 404) {
        throw new Error(`HTTP ${response.status} for ${url}`);
    }
    return response.ok;
}

async function fetchResourceList(ref, resourceList) {
    const url = `${UPSTREAM}/${ref}/${resourceList}`;
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} for ${url}`);
    }
    const resources = resourcesListedIn(await response.text());
    if (resources.length === 0) {
        throw new Error(`no resources parsed from ${url}`);
    }
    return resources;
}

async function main(requestedRefs) {
    const metadata = JSON.parse(
        await readFile(
            path.join(GNOME_PLATFORM_ROOT, 'assets/metadata.json'),
            'utf8',
        ),
    );
    const refs = refsToCheck(requestedRefs, metadata['shell-version']);
    const extensionDirectory = path.join(
        GNOME_PLATFORM_ROOT,
        'dist',
        metadata.uuid,
    );
    const readModule = (file) =>
        readFile(path.join(extensionDirectory, file), 'utf8');

    for (const requested of refs) {
        const ref = await publishedRef(requested, {
            hasRef: hasUpstreamRef,
            listTags: fetchTagNames,
        });
        const results = await checkImports(readModule, (resourceList) =>
            fetchResourceList(ref, resourceList),
        );
        for (const { entry, checked, missing } of results) {
            console.log(
                `${ref} ${entry}: ${checked} imports checked, ${missing.length} missing`,
            );
            for (const [resource, importers] of missing) {
                console.log(
                    `  ${resource} (imported by ${importers.join(', ')})`,
                );
                process.exitCode = 1;
            }
        }
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await main(process.argv.slice(2));
}
