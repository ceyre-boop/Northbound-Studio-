#!/bin/sh
# Compress a built room (build_room.py's room.glb) into brand/3d/desk.glb. Usage: pack.sh <room.glb>
set -e
cd "$(dirname "$0")/../.."
T=$(mktemp -d)
bunx --bun @gltf-transform/cli@4 webp "$1" "$T/a.glb" --quality 82
bunx --bun @gltf-transform/cli@4 meshopt "$T/a.glb" brand/3d/desk.glb
rm -r "$T"
ls -l brand/3d/desk.glb
