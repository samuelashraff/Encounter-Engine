## Setup

Run

```bash
cd backend
python -m venv venv
```
Then, on Linux/macOS:

```bash
source venv/bin/activate
```

Or on Windows:

```bash
venv\Scripts\activate
```

And finally:

```bash
pip install -r requirements.txt
cp .env.example .env   # then adjust REDIS_URL / ALLOWED_ORIGINS if needed
uvicorn main:socket_app --reload
```

The backend needs a Redis server. The easiest way is `docker compose up redis` from the repo root,
which exposes Redis on `localhost:6379`.

To leave the virtual environment:

```bash
deactivate
```

## Tests

The tests use an in-memory fake Redis and a fake monster API, so they need neither Redis nor
internet access:

```bash
pip install -r requirements-dev.txt
python -m pytest
```

## Socket events

Every client → server event is answered through a Socket.IO acknowledgement,
`{"ok": true, ...}` or `{"ok": false, "error": "..."}`. See `handlers.py` (server) and
`frontend/src/types/events.ts` (client) for the full contract; the two must stay in sync.
