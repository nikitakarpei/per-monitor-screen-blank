import { expect } from 'vitest';

import { extensionUuid, gnomeVersionUnderTest } from './extension-under-test';
import { HeadlessShell, MONITOR_HEIGHT, MONITOR_WIDTH } from './headless-shell';

export { IDLE_SECONDS } from './headless-shell';

interface Screen {
    readonly monitorCount: number;
    readonly blankMonitors: readonly number[];
    readonly cursorVisible: boolean;
}

interface Point {
    readonly x: number;
    readonly y: number;
}

/** The middle of a monitor, counting from the left. */
export function middleOfMonitor(index: number): Point {
    return { x: MONITOR_WIDTH * (index + 0.5), y: MONITOR_HEIGHT / 2 };
}

const WAIT = { timeout: 15_000, interval: 100 };
// The Shell's own. The container has no GNOME display manager to lock with,
// and it announces a client window it did not launch itself as "ready" under
// the client's interpreter name (see openWindow).
const EXPECTED_NOTIFICATIONS = new Set(['Screen Lock disabled', 'gjs']);
const PROBLEM =
    /JS ERROR|per-monitor-screen-blank.*\b(ERROR|WARN|CRITICAL)\b|\b(CRITICAL|WARNING)\b.*per-monitor-screen-blank/;

/** A headless Shell seen the way a user of this extension sees it. */
export class TestDesktop {
    static async start(): Promise<TestDesktop> {
        const shell = await HeadlessShell.start(gnomeVersionUnderTest());
        await shell.evaluate(
            `import('file:///container/shell-probe.js').then(module => {
                globalThis.probe = module.createProbe();
                globalThis.probe.hideOverview();
            })`,
        );
        return new TestDesktop(shell);
    }

    private seenLogLines = 0;

    private constructor(private readonly shell: HeadlessShell) {}

    async movePointer({ x, y }: Point): Promise<void> {
        await this.probe(`movePointer(${String(x)}, ${String(y)})`);
    }

    async movePointerBy(dx: number, dy: number): Promise<void> {
        await this.probe(`movePointerBy(${String(dx)}, ${String(dy)})`);
    }

    async startJitter(): Promise<void> {
        await this.probe('startJitter()');
    }

    async stopJitter(): Promise<void> {
        await this.probe('stopJitter()');
    }

    async screen(): Promise<Screen> {
        return (await this.probe('screen()')) as Screen;
    }

    async windowTitles(): Promise<string[]> {
        return (await this.probe('windowTitles()')) as string[];
    }

    /** Opens a client window and waits for it to show on the first monitor. */
    async openWindow(title: string): Promise<void> {
        await this.shell.exec(
            'bash',
            '-c',
            'setsid gjs -m /container/client-window.js "$0" </dev/null >/dev/null 2>&1 &',
            title,
        );
        await expect.poll(() => this.windowTitles(), WAIT).toContain(title);
        expect(
            await this.probe(`windowMonitor(${JSON.stringify(title)})`),
        ).toBe(0);
    }

    async focusWindow(title: string): Promise<void> {
        await this.probe(`focusWindow(${JSON.stringify(title)})`);
    }

    async maximizeWindow(title: string): Promise<void> {
        await this.probe(`maximizeWindow(${JSON.stringify(title)})`);
    }

    async minimizeWindow(title: string): Promise<void> {
        await this.probe(`minimizeWindow(${JSON.stringify(title)})`);
    }

    /** What the extension has told the compositor so far, oldest first. */
    async unredirectionChanges(): Promise<string[]> {
        const lines = await this.shell.logLines();
        return lines.flatMap(
            (line) =>
                /(Disabling|Enabling) unredirection in compositor/
                    .exec(line)
                    ?.slice(1, 2) ?? [],
        );
    }

    /** Waits until the screen matches, failing with the last mismatch. */
    async expectScreen(expected: Partial<Screen>): Promise<void> {
        await expect.poll(() => this.screen(), WAIT).toMatchObject(expected);
    }

    /** Waits until one monitor shows its contents, whatever the others do. */
    async expectAwake(monitor: number): Promise<void> {
        const blankMonitors = async (): Promise<readonly number[]> => {
            const screen = await this.screen();
            return screen.blankMonitors;
        };
        await expect.poll(blankMonitors, WAIT).not.toContain(monitor);
    }

    /** Parks the pointer and waits for every monitor to blank. */
    async restAt(point: Point): Promise<void> {
        await this.movePointer(point);
        await this.expectScreen({
            blankMonitors: [0, 1],
            cursorVisible: false,
        });
    }

    async enableExtension(): Promise<void> {
        await this.shell.exec('gnome-extensions', 'enable', extensionUuid);
    }

    async disableExtension(): Promise<void> {
        await this.shell.exec('gnome-extensions', 'disable', extensionUuid);
    }

    async openPreferences(): Promise<void> {
        await this.shell.exec('gnome-extensions', 'prefs', extensionUuid);
    }

    async layOutMonitors(...connectors: string[]): Promise<void> {
        await this.shell.exec(
            'gjs',
            '-m',
            '/container/display-config.js',
            ...connectors,
        );
    }

    /** Fails on errors, warnings or notifications since the previous call. */
    async expectNoProblems(): Promise<void> {
        const lines = await this.shell.logLines();
        const problems = lines
            .filter((line) => PROBLEM.test(line))
            .slice(this.seenLogLines);
        this.seenLogLines += problems.length;
        expect(problems).toEqual([]);
        const titles = (await this.probe('notificationTitles()')) as string[];
        expect(
            titles.filter((title) => !EXPECTED_NOTIFICATIONS.has(title)),
        ).toEqual([]);
    }

    async stop(): Promise<void> {
        await this.shell.stop();
    }

    private async probe(call: string): Promise<unknown> {
        return this.shell.evaluate(`globalThis.probe.${call}`);
    }
}
