// gjs client for org.gnome.Shell.Eval: prints the JSON result of the code given
// as the only argument.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';

const [code] = System.programArgs;
const reply = Gio.DBus.session.call_sync(
    'org.gnome.Shell',
    '/org/gnome/Shell',
    'org.gnome.Shell',
    'Eval',
    new GLib.Variant('(s)', [code]),
    new GLib.VariantType('(bs)'),
    Gio.DBusCallFlags.NONE,
    10_000,
    null,
);
const [succeeded, result] = reply.deepUnpack();
if (!succeeded) {
    printerr(result || 'Eval refused: is the Shell in unsafe mode?');
    System.exit(1);
}
print(result);
