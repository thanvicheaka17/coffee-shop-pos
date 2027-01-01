FROM node:24-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci && mkdir -p /data/uploads && chown -R node:node /data
ENV SESSION_DIR=/data UPLOAD_DIR=/data/uploads
VOLUME /data
EXPOSE 44100

# The source code is mounted by docker-compose.dev.yml.
FROM base AS development
ENV NODE_ENV=development
USER node
CMD ["sh", "-c", "npx tailwindcss -i app/styles.css -o public/styles.css --watch=always & exec npm run dev"]

FROM base AS production
COPY . .
RUN npm run css && npm prune --omit=dev
ENV NODE_ENV=production
USER node
CMD ["node", "--import", "remix/node-tsx", "server.ts"]
