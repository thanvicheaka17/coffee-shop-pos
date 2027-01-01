#!/bin/bash
# Starts the three programs. If one stops, all stop, and the host starts the container again.
set -euo pipefail

# The host, such as Railway or Render, chooses the public port.
sed -i "s/__PORT__/${PORT:-8080}/" /etc/nginx/nginx.conf
# Sign-ins and product photos. Attach a volume or disk at /data, or every deploy deletes them.
mkdir -p /data/uploads
chown -R app:app /data

as_app() { exec setpriv --reuid=app --regid=app --init-groups "$@"; }

(as_app alembic upgrade head)
(as_app uvicorn main:app --host 127.0.0.1 --port 18000) &
# The login page works without the API, so visitors must not get it before the API is ready.
until (exec 3<>/dev/tcp/127.0.0.1/18000) 2>/dev/null; do
  # Not "kill -0": hosts such as Render do not let root signal the programs of another user.
  [ -n "$(jobs -pr)" ] || { echo "The API did not start." >&2; exit 1; }
  sleep 0.2
done
(
  cd /frontend
  export NODE_ENV=production PORT=44100 API_URL=http://127.0.0.1:18000/api TRUST_PROXY=1
  export SESSION_DIR=/data UPLOAD_DIR=/data/uploads
  as_app node --import remix/node-tsx server.ts
) &
nginx -g 'daemon off;' &

stop() {
  # The user "app" stops its own programs, for the same reason.
  setpriv --reuid=app --regid=app --init-groups bash -c 'kill -TERM -1' 2>/dev/null || true
  kill $(jobs -p) 2>/dev/null || true
}
# The host stopped the container, such as for a new version.
trap 'stop; wait; exit 0' TERM INT

wait -n || true
echo "A part of the app stopped. Stopping the rest." >&2
stop
# Not 0, because some hosts only restart after a failure.
exit 1
