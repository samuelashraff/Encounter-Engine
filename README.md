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

## Configuration

Defaults work out of the box for `localhost`. To change them, copy `.env.example` to `.env`
(next to `docker-compose.yaml`) and edit it:

| Variable | Default | Purpose |
|---|---|---|
| `ALLOWED_ORIGINS` | `http://localhost:5173` | Comma-separated frontend origins the backend accepts (CORS + sockets) |
| `VITE_BACKEND_URL` | *(empty)* | Backend URL used by the browser. Empty means port 8000 on the same host that served the page |

### Playing over your local network

1. Find your machine's LAN IP (e.g. `192.168.1.20`).
2. In `.env`, set `ALLOWED_ORIGINS=http://localhost:5173,http://192.168.1.20:5173`.
3. Run `docker compose up --build` and have friends open `http://192.168.1.20:5173`.
