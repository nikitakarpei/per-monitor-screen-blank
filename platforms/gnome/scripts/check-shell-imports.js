// Fails when the built extension imports a GNOME Shell module that a GNOME
// version does not ship. Checks the versions declared in metadata.json, or the
// gnome-shell git refs given as arguments (for example: main).
//
// Catches removed or moved modules only, not removed members or signals.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';

const GNOME_PLATFORM_ROOT = path.resolve(import.meta.dirname, '..');
const UPSTREAM = 'https://raw.githubusercontent.com/GNOME/gnome-shell';

// The Shell process and the preferences process load from separate bundles.
const RESOURCE_LISTS = [
    'js/js-resources.gresource.xml',
    'js/dbusServices/org.gnome.Shell.Extensions.src.gresource.xml',
];

export function resourceImportsOf(source) {
    return ts
        .preProcessFile(source, true, true)
        .importedFiles.map(({ fileName }) => fileName)
        .filter((fileName) => fileName.startsWith('resource://'));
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

async function importsOfBuiltExtension(extensionDirectory) {
    const entries = await readdir(extensionDirectory, { recursive: true });
    const importers = new Map();
    for (const file of entries.filter((entry) => entry.endsWith('.js'))) {
        const source = await readFile(
            path.join(extensionDirectory, file),
            'utf8',
        );
        for (const resource of resourceImportsOf(source)) {
            importers.set(resource, [...(importers.get(resource) ?? []), file]);
        }
    }
    // Finding nothing means the check is broken, not that the build is fine.
    if (importers.size === 0) {
        throw new Error(`no resource:// imports in ${extensionDirectory}`);
    }
    return importers;
}

async function resourcesShippedAt(ref) {
    const lists = await Promise.all(
        RESOURCE_LISTS.map(async (list) => {
            const url = `${UPSTREAM}/${ref}/${list}`;
            const response = await fetch(url);
            if (!response.ok) {
                throw new Error(`HTTP ${response.status} for ${url}`);
            }
            const resources = resourcesListedIn(await response.text());
            if (resources.length === 0) {
                throw new Error(`no resources parsed from ${url}`);
            }
            return resources;
        }),
    );
    return new Set(lists.flat());
}

async function main(requestedRefs) {
    const metadata = JSON.parse(
        await readFile(
            path.join(GNOME_PLATFORM_ROOT, 'assets/metadata.json'),
            'utf8',
        ),
    );
    const refs =
        requestedRefs.length > 0
            ? requestedRefs
            : metadata['shell-version'].map((version) => `gnome-${version}`);
    const importers = await importsOfBuiltExtension(
        path.join(GNOME_PLATFORM_ROOT, 'dist', metadata.uuid),
    );

    for (const ref of refs) {
        const shipped = await resourcesShippedAt(ref);
        const missing = [...importers.keys()].filter(
            (resource) => !shipped.has(resource),
        );
        console.log(
            `${ref}: ${importers.size} imports checked, ${missing.length} missing`,
        );
        for (const resource of missing) {
            console.log(
                `  ${resource} (imported by ${importers.get(resource).join(', ')})`,
            );
            process.exitCode = 1;
        }
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    await main(process.argv.slice(2));
}
