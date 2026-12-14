import GLib from 'gi://GLib';
import type Meta from 'gi://Meta';
import type { Disposable } from '@pmsb/lifecycle';
import type {
    PlatformEventEmitter,
    PointerSource,
    LoggerPort,
} from '@pmsb/application';
import type { GnomeMonitorIndex } from './gnome-monitor-index.js';
import type { PointerPosition } from '@pmsb/domain';

const SAMPLE_INTERVAL_MS = 100;

interface PointerSample {
    x: number;
    y: number;
    monitorIndex: number;
}

export class GnomePointerSource implements PointerSource, Disposable {
    readonly #cursorTracker: Meta.CursorTracker;
    readonly #indexResolver: GnomeMonitorIndex;
    readonly #emitter: PlatformEventEmitter;
    readonly #logger: LoggerPort;
    #positionSignalId?: number;
    #sampleSourceId?: number;
    #lastSample: PointerSample;

    constructor(
        logger: LoggerPort,
        eventEmitter: PlatformEventEmitter,
        indexResolver: GnomeMonitorIndex,
    ) {
        this.#emitter = eventEmitter;
        this.#logger = logger;
        this.#indexResolver = indexResolver;
        this.#cursorTracker = global.backend.get_cursor_tracker();
        this.#lastSample = this.#readSample();

        this.#positionSignalId = this.#cursorTracker.connect(
            'position-invalidated',
            () => this.#scheduleSample(),
        );
    }

    dispose(): void {
        if (this.#positionSignalId !== undefined) {
            this.#cursorTracker.disconnect(this.#positionSignalId);
            this.#positionSignalId = undefined;
        }
        if (this.#sampleSourceId !== undefined) {
            void GLib.Source.remove(this.#sampleSourceId);
            this.#sampleSourceId = undefined;
        }
    }

    getPointerPosition(): PointerPosition {
        const { x, y, monitorIndex } = this.#readSample();
        const monitorId = this.#indexResolver.getMonitorIdByIndex(monitorIndex);

        return { x, y, monitorId };
    }

    #readSample(): PointerSample {
        const [x, y] = global.get_pointer();
        const monitorIndex = global.display.get_current_monitor();

        return { x, y, monitorIndex };
    }

    /** Coalesces the per-motion-event signal into one sample per interval. */
    #scheduleSample(): void {
        if (this.#sampleSourceId !== undefined) {
            return;
        }

        this.#sampleSourceId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            SAMPLE_INTERVAL_MS,
            () => {
                this.#sampleSourceId = undefined;
                try {
                    this.#publishMovement();
                } catch (error) {
                    this.#logger.error(
                        `failed to handle pointer sample`,
                        error as object | undefined,
                    );
                }
                return GLib.SOURCE_REMOVE;
            },
        );
    }

    #publishMovement(): void {
        const previous = this.#lastSample;
        const current = this.#readSample();
        const monitorChanged = previous.monitorIndex !== current.monitorIndex;

        if (
            !monitorChanged &&
            previous.x === current.x &&
            previous.y === current.y
        ) {
            return;
        }

        this.#lastSample = current;

        const monitorId = this.#indexResolver.getMonitorIdByIndex(
            current.monitorIndex,
        );

        if (monitorChanged) {
            const previousMonitorId =
                this.#indexResolver.tryGetMonitorIdByIndex(
                    previous.monitorIndex,
                );
            if (previousMonitorId === undefined) {
                // Not a warning: unplugging is normal, and warnings notify the user.
                this.#logger.info(
                    'pointer left a monitor that is no longer connected; skipping this sample',
                );
                return;
            }

            this.#emitter.emit({
                type: 'pointer-position-changed',
                payload: {
                    monitorId: previousMonitorId,
                },
            });

            this.#emitter.emit({
                type: 'pointer-monitor-changed',
                payload: {
                    monitorId,
                    previousMonitorId,
                },
            });
        }

        this.#emitter.emit({
            type: 'pointer-position-changed',
            payload: {
                monitorId,
            },
        });
    }
}
