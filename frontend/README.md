# Coffee Shop POS: Frontend

Remix 3 web app for the FastAPI backend in the parent folder. Styled with Tailwind CSS.

## Setup

To run the frontend and backend together with Docker, see the README in the parent folder. To run only
this app without Docker:

Needs Node.js 24.3 or newer (`nvm use`), and the backend running on http://localhost:8101.

```sh
npm install
npm run dev
```

Open http://localhost:44100 and sign in with a backend account.

While changing styles, also run `npm run css:watch` in a second terminal.

| Command | Purpose |
|---|---|
| `npm run dev` | Development server, restarts on changes |
| `npm run hmr` | Development server with live browser updates |
| `npm start` | Production server. There is no separate build step |
| `npm test` | Unit and router tests. They use a fake API |
| `npm run test:e2e` | Browser tests against a real backend, see below |
| `npm run typecheck` | TypeScript check |

## Environment variables

They are read from the `.env` of the parent folder. Only `SESSION_SECRET` is needed there.

| Variable | Default | Description |
|---|---|---|
| `API_URL` | `http://localhost:8101/api` | Backend URL with its prefix. Only used on the server |
| `PORT` | `44100` | Port of this app |
| `SESSION_SECRET` | | Signs the session cookie. Required in production |
| `SESSION_DIR` | `./node_modules/.cache/sessions` | Sessions and API tokens. Set it to a permanent folder in production |
| `UPLOAD_DIR` | `./uploads` | Product photos. Must survive restarts, and belongs in your backups |
| `TRUST_PROXY` | | `1` when behind a reverse proxy, see Deployment |

## How it works

```text
browser  ->  Remix server (app/actions)  ->  app/api/services.ts  ->  FastAPI
```

- The browser never talks to FastAPI and never sees its tokens. It only has a signed, HTTP-only
  session cookie. Tokens are stored in `SESSION_DIR`.
- `app/api/client.ts` adds the token, refreshes it and turns every failure into an `ApiError`.
  Refresh tokens work once, so parallel requests share one refresh. For the same reason, run only
  **one** app process per `SESSION_DIR`.
- `app/middleware/app.ts` requires a login for every page except `/login`. New routes are protected
  by default. Pages check permissions early, and the backend always checks them again.
- Forms work without JavaScript. The POS screen (`app/actions/pos/public`) runs in the browser. Its
  totals are previews: the backend calculates the real ones.
- `app/api/types.ts` mirrors the backend schemas. Update it when they change.

## Not available yet

The backend has no `/reports` endpoints yet. Until it does, there is no Reports page or CSV export,
and the dashboard shows only what the order list can answer: order counts and recent orders, without
sales values or top products.

## Browser tests

They use the installed Google Chrome and **create real records**, so use a backend with a throwaway
database:

```sh
E2E_API_URL=http://localhost:8199/api E2E_USERNAME=... E2E_PASSWORD=... npm run test:e2e
```

## Deployment

`docker compose up -d --build` in the parent folder runs the whole app. To run only this one:

```sh
docker build -t coffee-shop-pos-frontend .
docker run -p 127.0.0.1:44100:44100 -v pos_sessions:/data \
  -e API_URL=http://BACKEND_HOST:8101/api -e SESSION_SECRET=... -e TRUST_PROXY=1 \
  coffee-shop-pos-frontend
```

Serve it over HTTPS through a proxy that sets these headers. With `TRUST_PROXY=1` the app then knows
it is on HTTPS and marks its cookie as secure. Without them, forms are rejected with a 403.

```nginx
location / {
  proxy_pass http://127.0.0.1:44100;
  proxy_set_header Host $host;
  # For the dashboard's live updates
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection $http_connection;
  proxy_set_header Forwarded "";
  proxy_set_header X-Forwarded-Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $remote_addr;
}
```
