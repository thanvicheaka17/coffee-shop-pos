# The whole app in one container: nginx, the API and the frontend. Railway builds this file.
# On your own computer, docker-compose.yml uses Dockerfile.api and frontend/Dockerfile instead.
FROM node:24-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
RUN npm run css && npm prune --omit=dev

FROM python:3.12-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends nginx-light libstdc++6 \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --uid 1000 app
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY alembic.ini main.py ./
COPY migrations ./migrations
COPY app ./app
COPY --from=frontend /usr/local/bin/node /usr/local/bin/node
COPY --from=frontend /frontend /frontend
COPY docker/railway/nginx.conf /etc/nginx/nginx.conf
COPY docker/railway/start.sh /start.sh
CMD ["bash", "/start.sh"]
