#!/bin/bash
# Builds the end-to-end image for one GNOME Shell major version and prints what
# `gnome-shell --version` says inside it, which may be an older major: a Fedora
# release in development does not have its GNOME yet.
# Usage: build-image.sh <gnome-major> <image-tag>
set -eu

# Fedora release N ships GNOME Shell N + 6.
podman build --quiet --build-arg=FEDORA="$(($1 - 6))" --tag="$2" \
    "$(dirname -- "$0")" >&2
podman run --rm "$2" gnome-shell --version
