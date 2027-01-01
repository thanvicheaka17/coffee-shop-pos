# Coffee Shop POS

A point-of-sale web app for a single coffee shop. Staff take orders and print receipts, and managers look
after the menu, customers, staff accounts and sales.

It has a Remix frontend (`frontend/`), a FastAPI backend (`app/`) and a PostgreSQL database. You can run it
[with Docker](#setup-with-docker), which is easier, or [without Docker](#setup-without-docker).

## Settings

Both ways use one `.env` file in this folder. Create it first:

```bash
cp .env.example .env
```

Then fill it in:

| Name | Value |
|---|---|
| `APP_PORT` | Port of the app with Docker. Default: `5000` |
| `APP_ENV` | `development` shows the API docs at `/docs`. `production` hides them (404) |
| `POSTGRES_PASSWORD` | Database password. Use only letters and digits |
| `DATABASE_URL` | Replace `PASSWORD` in it with the same database password |
| `DEFAULT_ADMIN_EMAIL` | The first admin signs in with this as the username |
| `DEFAULT_ADMIN_PASSWORD` | Password of the first admin |
| `SECRET_KEY` | Generate one with `openssl rand -hex 32` |
| `SESSION_SECRET` | Generate another one with `openssl rand -hex 32` |

Keep the other values as they are. Never share or commit `.env`.

## Setup with Docker

You need [Docker](https://docs.docker.com/get-docker/) with Docker Compose.

1. Build and start the app. This also creates the database tables:

   ```bash
   docker compose up -d --build --wait
   ```

2. Add the roles, the first admin and a sample menu. Do this only the first time:

   ```bash
   docker compose exec api python -m app.seeders
   ```

3. Open http://localhost:5000, or the port you set as `APP_PORT`, and sign in as the admin.

| Task | Command |
|---|---|
| Start | `docker compose up -d` |
| Start after changing the code or `.env` | `docker compose up -d --build` |
| Stop, and keep the data | `docker compose down` |
| See the logs | `docker compose logs -f` |

### Development with Docker

This runs the code in this folder and restarts when you change it:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

After changing `frontend/package.json`, add `-V` at the end.

## Setup without Docker

You need Python 3.12+, Node.js 24.3+ and PostgreSQL 16.

1. Create the database. Enter your `POSTGRES_PASSWORD` when asked for a password:

   ```bash
   sudo -u postgres createuser --pwprompt coffee_pos
   sudo -u postgres createdb --owner coffee_pos coffee_shop_pos
   ```

2. In `.env`, change the port in `DATABASE_URL` from `5433` to `5432`, the usual port of PostgreSQL.

3. Install the backend, create the tables and add the first data:

   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   alembic upgrade head
   python -m app.seeders
   ```

4. Start the backend, and leave it running:

   ```bash
   python main.py
   ```

5. In a second terminal, install and start the frontend:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

6. Open http://localhost:44100 and sign in as the admin.

Next time, only start the backend (`source .venv/bin/activate`, then `python main.py`) and the frontend
(`npm run dev` in `frontend/`). Stop each one with Ctrl+C. `APP_PORT` is not used without Docker.

## Common problems

| Problem | Fix |
|---|---|
| `port is already allocated` | Another program uses that port. Stop it, or change `APP_PORT` in `.env` |
| `Connection refused` from the database | Check that PostgreSQL is running and that the port in `DATABASE_URL` is right |
| `Invalid credentials` | Use `DEFAULT_ADMIN_EMAIL` as the username. Changing the admin values in `.env` later does not change the account |
| Forgotten admin password | `docker compose exec api python -m app.reset_owner_password`, or without Docker `python -m app.reset_owner_password` |
