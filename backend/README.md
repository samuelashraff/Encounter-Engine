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
`{"ok": true, ...}` or `{"ok": false, "error": {"code": "...", "detail": "..."}}`. See `handlers.py` (server) and
`frontend/src/types/events.ts` (client) for the full contract; the two must stay in sync.

### Errors

Handlers report failures by raising the exceptions in `exceptions.py` (one class per kind of failure,
named `...Exception`, each with a stable `code`). The frontend turns codes into wording for the user
in `frontend/src/utils/errors.ts`, so user-facing text never comes from the server. `detail` is
optional extra information for developers, such as which field failed validation. Anything
unexpected is logged and reported as `internal_error`.

To add an error: add a class to `exceptions.py`, then add its code to `ErrorCode` in
`frontend/src/types/events.ts` and its wording to `ERROR_MESSAGES`. TypeScript checks that every
code has wording, and `tests/test_exceptions.py` checks that every backend code reaches the frontend.
