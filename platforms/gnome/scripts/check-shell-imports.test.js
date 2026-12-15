import { describe, expect, it, vi } from 'vitest';

import {
    checkImports,
    importsOf,
    publishedRef,
    refsToCheck,
    resourceImportsReachableFrom,
    resourcesListedIn,
} from './check-shell-imports.js';

const MAIN = 'resource:///org/gnome/shell/ui/main.js';
const PREFS = 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const reading = (modules) => (file) =>
    file in modules
        ? Promise.resolve(modules[file])
        : Promise.reject(new Error(`no such module: ${file}`));

const listResources = (resourceList) =>
    Promise.resolve(
        resourceList === 'js/js-resources.gresource.xml' ? [MAIN] : [PREFS],
    );

const missingIn = async (modules) => {
    const results = await checkImports(reading(modules), listResources);
    return results.flatMap(({ missing }) => missing);
};

describe('importsOf', () => {
    it('finds static, re-exported and dynamic imports', () => {
        const source = `
            import * as Main from '${MAIN}';
            export { thing } from './thing.js';
            const menu = await import('resource:///org/gnome/shell/ui/popupMenu.js');
        `;

        expect(importsOf(source)).toEqual([
            MAIN,
            './thing.js',
            'resource:///org/gnome/shell/ui/popupMenu.js',
        ]);
    });

    it('ignores commented-out imports', () => {
        expect(importsOf(`// import '${MAIN}';`)).toEqual([]);
    });
});

describe('resourceImportsReachableFrom', () => {
    it('follows relative imports, including cycles', async () => {
        const importers = await resourceImportsReachableFrom(
            'extension.js',
            reading({
                'extension.js': `import './a/b.js';`,
                'a/b.js': `import '../c.js'; import 'gi://GLib';`,
                'c.js': `import './extension.js'; import '${MAIN}';`,
            }),
        );

        expect([...importers]).toEqual([[MAIN, ['c.js']]]);
    });

    it('fails when it finds no resource import to check', async () => {
        await expect(
            resourceImportsReachableFrom(
                'extension.js',
                reading({ 'extension.js': '' }),
            ),
        ).rejects.toThrow('no resource:// imports');
    });
});

describe('checkImports', () => {
    it('passes when each process imports from its own list', async () => {
        const missing = await missingIn({
            'extension.js': `import '${MAIN}';`,
            'prefs.js': `import '${PREFS}';`,
        });

        expect(missing).toEqual([]);
    });

    it('reports a module that only the other process has', async () => {
        const missing = await missingIn({
            'extension.js': `import '${MAIN}';`,
            'prefs.js': `import './shared.js'; import '${PREFS}';`,
            'shared.js': `import '${MAIN}';`,
        });

        expect(missing).toEqual([[MAIN, ['shared.js']]]);
    });
});

describe('refsToCheck', () => {
    it('checks the stable branch of each declared version', () => {
        expect(refsToCheck([], ['50', '51'])).toEqual(['gnome-50', 'gnome-51']);
    });

    it('prefers the requested refs', () => {
        expect(refsToCheck(['main'], ['51'])).toEqual(['main']);
    });

    it('fails when there is nothing to check', () => {
        expect(() => refsToCheck([], [])).toThrow('no shell-version');
    });
});

describe('publishedRef', () => {
    const upstream = (branches) => ({
        hasRef: async (ref) => branches.includes(ref),
        listTags: async () => ['52.alpha', '52.beta', '51.2'],
    });

    it('keeps a branch that exists', async () => {
        expect(await publishedRef('gnome-51', upstream(['gnome-51']))).toBe(
            'gnome-51',
        );
    });

    it('uses the latest tag of a version with no branch yet', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

        expect(await publishedRef('gnome-52', upstream([]))).toBe('52.beta');
        expect(warn).toHaveBeenCalledOnce();
        warn.mockRestore();
    });

    it('fails for a version with neither', async () => {
        await expect(publishedRef('gnome-53', upstream([]))).rejects.toThrow(
            'no branch and no tag',
        );
    });
});

describe('resourcesListedIn', () => {
    it('joins each file with the prefix of its group', () => {
        const xml = `
            <gresources>
              <gresource prefix="/org/gnome/shell">
                <file>ui/main.js</file>
              </gresource>
              <gresource prefix="/org/gnome/Shell/Extensions/js">
                <file preprocess="xml-stripblanks">extensions/prefs.js</file>
                <file alias="misc/config.js">config.js.in</file>
              </gresource>
            </gresources>
        `;

        expect(resourcesListedIn(xml)).toEqual([
            MAIN,
            PREFS,
            'resource:///org/gnome/Shell/Extensions/js/misc/config.js',
        ]);
    });

    it('does not list a commented-out file', () => {
        const xml = `
            <gresource prefix="/org/gnome/shell">
              <!-- <file>ui/pointerWatcher.js</file> -->
              <file>ui/main.js</file>
            </gresource>
        `;

        expect(resourcesListedIn(xml)).toEqual([MAIN]);
    });
});
