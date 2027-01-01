#!/bin/bash
# Starts the three programs. If one stops, all stop, and Railway starts the container again.
set -euo pipefail

# Railway chooses the public port.
sed -i "s/__PORT__/${PORT:-8080}/" /etc/nginx/nginx.conf
# Sign-ins and product photos. Attach a Railway volume at /data, or every deploy deletes them.
mkdir -p /data/uploads
chown -R app:app /data

as_app() { exec setpriv --reuid=app --regid=app --init-groups "$@"; }

(as_app alembic upgrade head)
(as_app uvicorn main:app --host 127.0.0.1 --port 18000) &
# The login page works without the API, so visitors must not get it before the API is ready.
until (exec 3<>/dev/tcp/127.0.0.1/18000) 2>/dev/null; do
  kill -0 $! 2>/dev/null || { echo "The API did not start." >&2; exit 1; }
  sleep 0.2
done
(
  cd /frontend
  export NODE_ENV=production PORT=44100 API_URL=http://127.0.0.1:18000/api TRUST_PROXY=1
  export SESSION_DIR=/data UPLOAD_DIR=/data/uploads
  as_app node --import remix/node-tsx server.ts
) &
nginx -g 'daemon off;' &

stop() { kill $(jobs -p) 2>/dev/null || true; }
# Railway stopped the container, such as for a new version.
trap 'stop; wait; exit 0' TERM INT

wait -n || true
echo "A part of the app stopped. Stopping the rest." >&2
stop
# Not 0, because Railway only restarts after a failure.
exit 1
