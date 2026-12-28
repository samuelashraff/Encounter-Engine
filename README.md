# Encounter-Engine
A web-based application to aid DnD groups in visualizing combat situations

## Requirements

- Docker (with Docker Compose)
- Node v24 and npm v11 (only needed to run the frontend outside Docker)
- Python 3.11 (only needed to run the backend outside Docker, see `backend/README.md`)

## Local Development

To start this application locally, run:

```bash
docker compose up --build
```

Then open http://localhost:5173.

Data is kept in PostgreSQL, in a Docker volume (`pgdata`) that survives restarts. The backend
brings the database schema up to date (Alembic migrations) every time it starts. To start over
with an empty database: `docker compose down -v`.

## Checks

GitHub Actions runs these on pull requests and on pushes to `master`, only for the part of the app
that changed (`.github/workflows/`). To run them yourself:

```bash
cd frontend && npm run lint && npm run build     # frontend
cd backend && python -m pytest                    # backend: needs Postgres (see backend/README.md)
```

## Configuration

Defaults work out of the box for `localhost`. To change them, copy `.env.example` to `.env`
(next to `docker-compose.yaml`) and edit it:

| Variable | Default | Purpose |
|---|---|---|
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated frontend origins the backend accepts (CORS + sockets) |
| `VITE_BACKEND_URL` | *(empty)* | Backend URL used by the browser. Empty means port 8000 on the same host that served the page |
| `SESSION_TTL_SECONDS` | `86400` (24h) | Sessions without an owner (from before accounts) expire after this long without any activity. Sessions created by an account are kept until their DM deletes them |
| `COOKIE_SECURE` | `false` | Send the login cookie over HTTPS only. Set to `true` once the app is served over HTTPS; leave `false` for plain-http local and LAN play |
| `POSTGRES_PORT` | `5433` | Port on your machine for the PostgreSQL container (not the usual 5432, which a local Postgres often uses); only needed outside Docker |

Only the DM needs an account (to create sessions and run them); players join with the session code
as guests. A DM's sessions are kept until they delete them, and listed under *My sessions* on the home
page. The DM can save the monsters on a board as an encounter in their account (*Save encounter* in the
session menu) and load it onto any of their sessions later (*Load encounter*).

For a fight, the DM clicks *Start combat*: everyone fills in their initiative (the final total;
the app adds no modifiers), and the *Turn order* panel shows the order, the round and whose turn
it is. The DM moves turns on, and players end their own; each player gets a popup when their
turn starts, and the DM when a monster's does. Players are identified per browser (an id kept in localStorage), so reloading the page
keeps you in your session, and two tabs in the same browser count as one player. To try the app as two
different players on one machine, use a private window or a second browser.

### Playing over your local network

1. Find your machine's LAN IP (e.g. `192.168.1.20`).
2. In `.env`, set `ALLOWED_ORIGINS=http://localhost:5173,http://192.168.1.20:5173`.
3. Run `docker compose up --build` and have friends open `http://192.168.1.20:5173`.
