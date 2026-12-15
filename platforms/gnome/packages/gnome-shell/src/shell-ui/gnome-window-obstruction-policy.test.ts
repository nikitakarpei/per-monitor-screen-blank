import type { PlatformEventSubscriber } from '@pmsb/application';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GnomeWindowObstructionPolicy } from './gnome-window-obstruction-policy.js';

type Handler = () => void;

class FakeWindow {
    minimized = false;
    maximized = false;
    monitor = 0;
    readonly handlers = new Map<number, { name: string; run: Handler }>();
    #nextId = 1;

    connect(name: string, run: Handler): number {
        const id = this.#nextId++;
        this.handlers.set(id, { name, run });
        return id;
    }

    disconnect(id: number): void {
        this.handlers.delete(id);
    }

    emit(name: string): void {
        for (const handler of this.handlers.values()) {
            if (handler.name === name) {
                handler.run();
            }
        }
    }

    is_maximized(): boolean {
        return this.maximized;
    }

    get_monitor(): number {
        return this.monitor;
    }
}

type PlatformEventHandler = (event: never) => void;

/** Records the handlers the policy registers so tests can fire them by name. */
class FakeEventBus {
    readonly handlers = new Map<string, PlatformEventHandler>();

    on(name: string, handler: PlatformEventHandler): () => void {
        this.handlers.set(name, handler);
        return () => this.handlers.delete(name);
    }
}

describe('GnomeWindowObstructionPolicy', () => {
    const disableUnredirect = vi.fn();
    const enableUnredirect = vi.fn();
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    let eventBus: FakeEventBus;
    let window: FakeWindow;
    let policy: GnomeWindowObstructionPolicy;

    beforeEach(() => {
        vi.clearAllMocks();
        eventBus = new FakeEventBus();
        window = new FakeWindow();
        vi.stubGlobal('global', {
            compositor: {
                disable_unredirect: disableUnredirect,
                enable_unredirect: enableUnredirect,
            },
            display: {
                connect: vi.fn(() => 1),
                disconnect: vi.fn(),
                get_monitor_in_fullscreen: () => false,
            },
            get_window_actors: () => [{ metaWindow: window }],
        });
        policy = new GnomeWindowObstructionPolicy(
            eventBus as unknown as PlatformEventSubscriber,
            logger as never,
            { getDisableWindowObstructionPolicy: () => false },
        );
        eventBus.handlers.get('overlay-shown')?.({
            monitorId: 'a',
            monitorIndex: 0,
        } as never);
    });

    afterEach(() => {
        policy.dispose();
        vi.unstubAllGlobals();
    });

    const observedProperties = () =>
        [...window.handlers.values()]
            .map(({ name }) => name)
            .filter((name) => name.startsWith('notify::'))
            .toSorted((a, b) => a.localeCompare(b));

    it('watches the Meta.Window properties is_maximized() and minimized depend on', () => {
        expect(observedProperties()).toEqual([
            'notify::maximized-horizontally',
            'notify::maximized-vertically',
            'notify::minimized',
        ]);
    });

    it('disables unredirection when a window on a blank monitor maximizes', () => {
        window.maximized = true;
        window.emit('notify::maximized-vertically');
        expect(disableUnredirect).toHaveBeenCalledOnce();
    });

    it('enables unredirection again when that window minimizes', () => {
        window.maximized = true;
        window.emit('notify::maximized-vertically');
        window.minimized = true;
        window.emit('notify::minimized');
        expect(enableUnredirect).toHaveBeenCalledOnce();
    });

    it('leaves no handler on a window once it is unmanaged', () => {
        window.emit('unmanaged');
        expect(window.handlers.size).toBe(0);
    });

    it('leaves no handler on any window once disposed', () => {
        policy.dispose();
        expect(window.handlers.size).toBe(0);
    });

    it('re-enables unredirection on dispose if it had disabled it', () => {
        window.maximized = true;
        window.emit('notify::maximized-horizontally');
        policy.dispose();
        expect(enableUnredirect).toHaveBeenCalledOnce();
    });
});
