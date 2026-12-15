// A minimal Wayland client: one window with the given title, kept open until
// the container goes away.
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import System from 'system';

const [title] = System.programArgs;

Gtk.init();
const loop = GLib.MainLoop.new(null, false);
const window = new Gtk.Window({
    title,
    default_width: 400,
    default_height: 300,
});
window.connect('close-request', () => {
    loop.quit();
    return false;
});
window.present();
loop.run();
