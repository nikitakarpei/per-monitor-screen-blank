#!/bin/bash
# Runs inside the container under dbus-run-session: installs the extension,
# seeds its settings and boots a headless two-monitor GNOME Shell.
# Expects UUID, SCHEMA, IDLE_SECONDS and RESOLUTION in the environment.
set -eu

mkdir -p -m 700 "$XDG_RUNTIME_DIR"
# No system bus in the container; the session bus stands in for it.
export DBUS_SYSTEM_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS"
export WAYLAND_DISPLAY=wayland-0
export G_MESSAGES_DEBUG='GNOME Shell'
export -p > /tmp/session-env

extension="$HOME/.local/share/gnome-shell/extensions/$UUID"
mkdir -p "$extension"
cp -R /ext/. "$extension/"
glib-compile-schemas "$extension/schemas"

gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['$UUID']"
gsettings set org.gnome.shell welcome-dialog-last-shown-version '999'

setting() { gsettings --schemadir "$extension/schemas" set "$@"; }
profile="$SCHEMA.profile:/${SCHEMA//.//}/profiles/e2e/"
setting "$SCHEMA" profile-ids "['e2e']"
setting "$SCHEMA" active-profile-id e2e
setting "$SCHEMA" idle-timeout-seconds "$IDLE_SECONDS"
setting "$SCHEMA" fade-duration-ms 0
setting "$profile" name E2E
setting "$profile" monitor-modes \
    '{"logical-monitor:meta-0":"auto","logical-monitor:meta-1":"auto"}'

exec gnome-shell --headless --wayland --unsafe-mode \
    --virtual-monitor "$RESOLUTION" --virtual-monitor "$RESOLUTION" \
    > /tmp/shell.log 2>&1
