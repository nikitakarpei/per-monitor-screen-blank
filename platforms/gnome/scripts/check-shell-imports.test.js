import { describe, expect, it } from 'vitest';

import { resourceImportsOf, resourcesListedIn } from './check-shell-imports.js';

describe('resourceImportsOf', () => {
    it('finds static, re-exported and dynamic Shell imports', () => {
        const source = `
            import * as Main from 'resource:///org/gnome/shell/ui/main.js';
            export { gettext } from 'resource:///org/gnome/shell/extensions/extension.js';
            const menu = await import('resource:///org/gnome/shell/ui/popupMenu.js');
        `;

        expect(resourceImportsOf(source)).toEqual([
            'resource:///org/gnome/shell/ui/main.js',
            'resource:///org/gnome/shell/extensions/extension.js',
            'resource:///org/gnome/shell/ui/popupMenu.js',
        ]);
    });

    it('ignores commented-out imports and other schemes', () => {
        const source = `
            // import 'resource:///org/gnome/shell/ui/pointerWatcher.js';
            import GLib from 'gi://GLib';
            import './local.js';
        `;

        expect(resourceImportsOf(source)).toEqual([]);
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
            'resource:///org/gnome/shell/ui/main.js',
            'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js',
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

        expect(resourcesListedIn(xml)).toEqual([
            'resource:///org/gnome/shell/ui/main.js',
        ]);
    });
});
