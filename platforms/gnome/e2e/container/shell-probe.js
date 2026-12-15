// Loaded into the headless Shell through Eval. Drives virtual input and reports
// what a user would see.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const OVERLAY_CLASS = 'per-monitor-screen-blank-overlay';

const findWindow = (title) => {
    const actor = global
        .get_window_actors()
        .find((candidate) => candidate.metaWindow.title === title);
    if (actor === undefined) {
        throw new Error(`no window titled ${title}`);
    }
    return actor.metaWindow;
};

export function createProbe() {
    const pointer = global.stage.context
        .get_backend()
        .get_default_seat()
        .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    let jitterSourceId = null;

    // Tests check these calls, not the extension's log text.
    const unredirectCalls = [];
    for (const method of ['disable_unredirect', 'enable_unredirect']) {
        const original = global.compositor[method].bind(global.compositor);
        global.compositor[method] = () => {
            unredirectCalls.push(method);
            original();
        };
    }

    const movePointerBy = (dx, dy) =>
        pointer.notify_relative_motion(GLib.get_monotonic_time(), dx, dy);

    return {
        unredirectCalls: () => unredirectCalls,
        hideOverview: () => Main.overview.hide(),
        movePointer: (x, y) =>
            pointer.notify_absolute_motion(GLib.get_monotonic_time(), x, y),
        movePointerBy,
        startJitter() {
            let step = 0;
            jitterSourceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4, () => {
                movePointerBy(step++ % 2 ? 3 : -3, 0);
                return GLib.SOURCE_CONTINUE;
            });
        },
        stopJitter() {
            GLib.source_remove(jitterSourceId);
            jitterSourceId = null;
        },
        screen: () => ({
            monitorCount: Main.layoutManager.monitors.length,
            blankMonitors: Main.layoutManager.uiGroup
                .get_children()
                .filter(
                    (actor) =>
                        actor.style_class === OVERLAY_CLASS &&
                        actor.opacity > 0,
                )
                .map((overlay) => {
                    const [x] = overlay.get_transformed_position();
                    return Main.layoutManager.monitors.findIndex(
                        (monitor) => monitor.x === x,
                    );
                })
                .sort(),
            cursorVisible: global.backend
                .get_cursor_tracker()
                .get_pointer_visible(),
        }),
        notificationTitles: () =>
            Main.messageTray
                .getSources()
                .flatMap((source) => source.notifications)
                .map((notification) => notification.title),
        // A client we did not launch asks for attention until focused.
        focusWindow: (title) => Main.activateWindow(findWindow(title)),
        maximizeWindow: (title) => findWindow(title).maximize(),
        minimizeWindow: (title) => findWindow(title).minimize(),
        windowMonitor: (title) => findWindow(title).get_monitor(),
        windowTitles: () =>
            global
                .get_window_actors()
                .map((actor) => actor.metaWindow.title ?? ''),
    };
}
