import { readFileSync } from 'node:fs';
import path from 'node:path';

interface ExtensionMetadata {
    readonly uuid: string;
    readonly 'settings-schema': string;
    readonly 'shell-version': readonly string[];
}

const platformRoot = path.resolve(import.meta.dirname, '..', '..');

const metadata = JSON.parse(
    readFileSync(path.join(platformRoot, 'assets/metadata.json'), 'utf8'),
) as ExtensionMetadata;

export const extensionUuid = metadata.uuid;
export const settingsSchema = metadata['settings-schema'];
export const builtExtensionDirectory = path.join(
    platformRoot,
    'dist',
    metadata.uuid,
);

/** The GNOME Shell version to test: GNOME_VERSION, else the newest declared. */
export function gnomeVersionUnderTest(): number {
    const requested =
        process.env['GNOME_VERSION'] ?? metadata['shell-version'].at(-1);
    const version = Number(requested);
    if (!Number.isInteger(version)) {
        throw new TypeError(`not a GNOME Shell version: ${String(requested)}`);
    }
    return version;
}
