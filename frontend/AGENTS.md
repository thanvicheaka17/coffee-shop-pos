# Coffee Shop POS Frontend Agent Guide

This is a Remix 3 app (not React). Read `README.md` for setup and architecture. Use these conventions when continuing to build it out.

## Commands

```sh
npm i
npm run dev
npm run hmr
npm run start
npm test
npm run typecheck
```

Use `npm run hmr` for live server and browser updates; `npm run dev` only watches and restarts the server. `npm run start` runs in production mode without a separate build step.

## Building Features

Refer to `./.agents/skills/remix/SKILL.md` for the full Remix mental model and how to find guides and API READMEs through `node_modules/remix/INDEX.md`.

### Interactive Components

- Wrap browser-hydrated components in `clientEntry(import.meta.url, Component)` inside `app/**/public/*.tsx` (props passed from SSR must be JSON-serializable).
- A component's setup function runs once per instance and returns a render function. Store state in setup locals, mutate them, and call `handle.update()` to re-render; read changing props from `handle.props`.
- Event handlers use `mix={on('click', async (event, signal) => ...)}`. The handler `signal` aborts automatically on re-entry or unmount — pass `{ signal }` to `fetch()` and check `if (signal.aborted) return`.
- Schedule mount or post-commit browser work with `handle.queueTask((signal) => ...)`.

## Layout

- `app/routes.ts`: the route contract. `app/router.ts`: middleware and controllers
- `app/api/`: the only code that talks to FastAPI. Add endpoints in `services.ts`, types in `types.ts`
- `app/middleware/`: login, permissions, security headers and API error pages
- `app/actions/<area>/controller.tsx`: pages and form actions of one area
- `app/ui/`: shared components. Use `Form` for every POST form: it adds the CSRF token
- `app/**/public/`: code that runs in the browser. Never import server code or secrets there
- Style with Tailwind classes. Shared classes such as `btn` and `card` are in `app/styles.css`
- Colours are `brand-*` (green), `ink-*` (neutrals) and `sun` (yellow, for the current page). Do not
  add other greys. Icons come from `app/ui/public/icon.tsx`. The font is self-hosted in `public/fonts`
