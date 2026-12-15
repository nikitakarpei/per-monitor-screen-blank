import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LoggerPort } from '@pmsb/application';
import { GnomePointerSource } from './gnome-pointer-source.js';
import type { GnomeMonitorIndex } from './gnome-monitor-index.js';

const sources = vi.hoisted(() => new Map<number, () => boolean>());

vi.mock('gi://GLib', () => {
    let nextId = 0;
    return {
        default: {
            PRIORITY_DEFAULT: 0,
            SOURCE_REMOVE: false,
            timeout_add: (_p: number, _ms: number, callback: () => boolean) => {
                sources.set(++nextId, callback);
                return nextId;
            },
            Source: { remove: (id: number) => sources.delete(id) },
        },
    };
});

function runDueSources(): void {
    for (const [id, callback] of sources) {
        sources.delete(id);
        callback();
    }
}

function movedOn(monitorId: string) {
    return { type: 'pointer-position-changed', payload: { monitorId } };
}

describe('GnomePointerSource', () => {
    const emit = vi.fn();
    const info = vi.fn();
    const warn = vi.fn();
    const disconnectObject = vi.fn();
    let onPositionInvalidated: () => void;
    let pointer: { x: number; y: number; monitor: number };
    let monitorIds: string[];
    let pointerSource: GnomePointerSource;

    const moveTo = (x: number, monitor: number) => {
        pointer = { x, y: 0, monitor };
        onPositionInvalidated();
    };
    const emittedEvents = (): unknown[] =>
        emit.mock.calls.map(([event]) => event as unknown);

    beforeEach(() => {
        vi.clearAllMocks();
        sources.clear();
        pointer = { x: 0, y: 0, monitor: 0 };
        monitorIds = ['left', 'right'];
        vi.stubGlobal('global', {
            get_pointer: () => [pointer.x, pointer.y, 0],
            display: { get_current_monitor: () => pointer.monitor },
            backend: {
                get_cursor_tracker: () => ({
                    connectObject: (_signal: string, handler: () => void) => {
                        onPositionInvalidated = handler;
                    },
                    disconnectObject,
                }),
            },
        });
        pointerSource = new GnomePointerSource(
            { info, warn, error: vi.fn() } as unknown as LoggerPort,
            { emit },
            {
                getMonitorIdByIndex: (index) => monitorIds[index]!,
                tryGetMonitorIdByIndex: (index) => monitorIds[index],
            } as GnomeMonitorIndex,
        );
    });

    afterEach(() => {
        pointerSource.dispose();
        vi.unstubAllGlobals();
    });

    it('publishes the first movement after construction', () => {
        moveTo(5, 0);
        runDueSources();

        expect(emittedEvents()).toEqual([movedOn('left')]);
    });

    it('coalesces a burst of motion into one sample of the latest position', () => {
        moveTo(5, 0);
        moveTo(6, 0);
        moveTo(2000, 1);

        expect(sources.size).toBe(1);
        runDueSources();
        expect(emittedEvents().at(-1)).toEqual(movedOn('right'));
    });

    it('reports the departed monitor before the change and the entered one', () => {
        moveTo(2000, 1);
        runDueSources();

        expect(emittedEvents()).toEqual([
            movedOn('left'),
            {
                type: 'pointer-monitor-changed',
                payload: { monitorId: 'right', previousMonitorId: 'left' },
            },
            movedOn('right'),
        ]);
    });

    it('counts motion that leaves the cursor in place, as at a screen edge', () => {
        onPositionInvalidated();
        runDueSources();

        expect(emittedEvents()).toEqual([movedOn('left')]);
    });

    it('skips without warning the user when the departed monitor is gone', () => {
        moveTo(2000, 1);
        runDueSources();
        emit.mockClear();
        monitorIds = ['left'];

        moveTo(10, 0);
        monitorIds = ['left', undefined as unknown as string];
        runDueSources();

        expect(info).toHaveBeenCalledOnce();
        expect(warn).not.toHaveBeenCalled();
        expect(emit).not.toHaveBeenCalled();
    });

    it('releases the signal and the pending sample on dispose', () => {
        moveTo(5, 0);
        pointerSource.dispose();

        expect(disconnectObject).toHaveBeenCalledWith(pointerSource);
        expect(sources.size).toBe(0);
    });
});
