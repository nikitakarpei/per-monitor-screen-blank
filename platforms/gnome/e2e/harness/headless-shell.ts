import { execFile } from 'node:child_process';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

import {
    builtExtensionDirectory,
    extensionUuid,
    settingsSchema,
} from './extension-under-test';

export const IDLE_SECONDS = 3;
export const MONITOR_WIDTH = 1280;
export const MONITOR_HEIGHT = 720;

const BOOT_TIMEOUT_MS = 60_000;
const containerDirectory = path.join(import.meta.dirname, '..', 'container');
const run = promisify(execFile);

async function podman(...parameters: string[]): Promise<string> {
    const { stdout, stderr } = await run('podman', parameters, {
        maxBuffer: 64 * 1024 * 1024,
    });
    return parameters[0] === 'logs' ? stdout + stderr : stdout;
}

async function buildImage(gnomeVersion: number, image: string): Promise<void> {
    const { stdout } = await run(
        'bash',
        [
            path.join(containerDirectory, 'build-image.sh'),
            String(gnomeVersion),
            image,
        ],
        { maxBuffer: 64 * 1024 * 1024 },
    );
    if (!stdout.startsWith(`GNOME Shell ${String(gnomeVersion)}.`)) {
        throw new Error(
            `wanted GNOME Shell ${String(gnomeVersion)}, image has ${stdout.trim()}`,
        );
    }
}

/** A GNOME Shell with the built extension, running headless in a container. */
export class HeadlessShell {
    static async start(gnomeVersion: number): Promise<HeadlessShell> {
        const image = `pmsb-e2e:${String(gnomeVersion)}`;
        await buildImage(gnomeVersion, image);
        const container = `pmsb-e2e-${String(gnomeVersion)}-${String(process.pid)}`;
        await podman(
            'run',
            '--detach',
            '--replace',
            `--name=${container}`,
            `--volume=${containerDirectory}:/container:ro`,
            `--volume=${builtExtensionDirectory}:/ext:ro`,
            `--env=UUID=${extensionUuid}`,
            `--env=SCHEMA=${settingsSchema}`,
            `--env=IDLE_SECONDS=${String(IDLE_SECONDS)}`,
            `--env=RESOLUTION=${String(MONITOR_WIDTH)}x${String(MONITOR_HEIGHT)}`,
            image,
            'dbus-run-session',
            '--',
            'bash',
            '/container/session.sh',
        );
        const shell = new HeadlessShell(container);
        await shell.waitForStartup();
        return shell;
    }

    private constructor(private readonly container: string) {}

    /** Runs a command inside the Shell's D-Bus session. */
    async exec(...command: string[]): Promise<string> {
        return podman(
            'exec',
            this.container,
            'bash',
            '-c',
            '. /tmp/session-env; exec "$@"',
            'bash',
            ...command,
        );
    }

    /** Evaluates JavaScript in the Shell and returns its JSON result. */
    async evaluate(code: string): Promise<unknown> {
        const output = await this.exec(
            'gjs',
            '-m',
            '/container/shell-eval.js',
            code,
        );
        const result = output.trim();
        return result === '' ? undefined : (JSON.parse(result) as unknown);
    }

    /** Everything the Shell and its D-Bus services have logged so far. */
    async logLines(): Promise<string[]> {
        const shellLog = await podman(
            'exec',
            this.container,
            'cat',
            // eslint-disable-next-line sonarjs/publicly-writable-directories -- a path inside the throwaway container
            '/tmp/shell.log',
        );
        const serviceLog = await podman('logs', this.container);
        return `${shellLog}\n${serviceLog}`.split('\n');
    }

    async stop(): Promise<void> {
        await podman('rm', '--force', '--time=0', this.container);
    }

    private async waitForStartup(): Promise<void> {
        const deadline = Date.now() + BOOT_TIMEOUT_MS;
        for (;;) {
            try {
                await this.evaluate(
                    `if (Main.layoutManager._startingUp) throw new Error('starting')`,
                );
                break;
            } catch (error) {
                if (Date.now() > deadline) {
                    const log = await podman('logs', this.container);
                    await this.stop();
                    throw new Error(`GNOME Shell did not start:\n${log}`, {
                        cause: error,
                    });
                }
                await delay(500);
            }
        }
    }
}
