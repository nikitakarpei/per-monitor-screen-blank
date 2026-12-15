// gjs client for Mutter's DisplayConfig: lays out the connectors given as
// arguments left to right, the first one primary. Unlisted monitors are off.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const TEMPORARY = 1;

function displayConfig(method, parameters) {
    return Gio.DBus.session.call_sync(
        'org.gnome.Mutter.DisplayConfig',
        '/org/gnome/Mutter/DisplayConfig',
        'org.gnome.Mutter.DisplayConfig',
        method,
        parameters,
        null,
        Gio.DBusCallFlags.NONE,
        10_000,
        null,
    );
}

const [serial, monitors] = displayConfig('GetCurrentState', null).deepUnpack();
let offset = 0;
const layout = System.programArgs.map((connector, index) => {
    const [, modes] = monitors.find(([[name]]) => name === connector);
    const [modeId, width] = modes[0];
    const x = offset;
    offset += width;
    return [x, 0, 1, 0, index === 0, [[connector, modeId, {}]]];
});
displayConfig(
    'ApplyMonitorsConfig',
    new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [
        serial,
        TEMPORARY,
        layout,
        {},
    ]),
);
