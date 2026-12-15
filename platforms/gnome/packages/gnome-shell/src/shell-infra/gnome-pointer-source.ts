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

export class GnomePointerSource implements PointerSource, Disposable {
    readonly #cursorTracker: Meta.CursorTracker;
    readonly #indexResolver: GnomeMonitorIndex;
    readonly #emitter: PlatformEventEmitter;
    readonly #logger: LoggerPort;
    #cooldownSourceId?: number;
    #movedDuringCooldown = false;
    #lastMonitorIndex: number;

    constructor(
        logger: LoggerPort,
        eventEmitter: PlatformEventEmitter,
        indexResolver: GnomeMonitorIndex,
    ) {
        this.#emitter = eventEmitter;
        this.#logger = logger;
        this.#indexResolver = indexResolver;
        this.#cursorTracker = global.backend.get_cursor_tracker();
        this.#lastMonitorIndex = global.display.get_current_monitor();

        this.#cursorTracker.connectObject(
            'position-invalidated',
            () => this.#onPointerMoved(),
            this,
        );
    }

    dispose(): void {
        this.#cursorTracker.disconnectObject(this);
        if (this.#cooldownSourceId !== undefined) {
            void GLib.Source.remove(this.#cooldownSourceId);
            this.#cooldownSourceId = undefined;
        }
    }

    getPointerPosition(): PointerPosition {
        const [x, y] = global.get_pointer();
        const monitorId = this.#indexResolver.getMonitorIdByIndex(
            global.display.get_current_monitor(),
        );

        return { x, y, monitorId };
    }

    #onPointerMoved(): void {
        if (this.#cooldownSourceId !== undefined) {
            this.#movedDuringCooldown = true;
            return;
        }

        this.#publishAndCoolDown();
    }

    /** Publishes now, then at most once per interval while motion continues. */
    #publishAndCoolDown(): void {
        this.#movedDuringCooldown = false;
        this.#cooldownSourceId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            SAMPLE_INTERVAL_MS,
            () => {
                this.#cooldownSourceId = undefined;
                if (this.#movedDuringCooldown) {
                    this.#publishAndCoolDown();
                }
                return GLib.SOURCE_REMOVE;
            },
        );

        try {
            this.#publishMovement();
        } catch (error) {
            this.#logger.error(
                `failed to handle pointer sample`,
                error as object | undefined,
            );
        }
    }

    #publishMovement(): void {
        const previousMonitorIndex = this.#lastMonitorIndex;
        const monitorIndex = global.display.get_current_monitor();
        this.#lastMonitorIndex = monitorIndex;

        const monitorId = this.#indexResolver.getMonitorIdByIndex(monitorIndex);

        if (monitorIndex !== previousMonitorIndex) {
            const previousMonitorId =
                this.#indexResolver.tryGetMonitorIdByIndex(
                    previousMonitorIndex,
                );
            if (previousMonitorId === undefined) {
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
