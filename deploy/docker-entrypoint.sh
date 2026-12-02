#!/bin/sh
set -eu

# If a persistent volume is mounted at /app/data, it starts empty and hides the
# bundled games. Copy the bundled data in once so the seed library survives.
if [ ! -f /app/data/games.json ] && [ -d /opt/swatted-seed ]; then
  echo "[swatted] Seeding /app/data from bundled data"
  mkdir -p /app/data
  cp -a /opt/swatted-seed/. /app/data/
fi

exec node server.js
