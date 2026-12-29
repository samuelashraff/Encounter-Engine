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
cp .env.example .env   # then set DATABASE_URL (see below) and ALLOWED_ORIGINS if needed
alembic upgrade head   # bring the database schema up to date
uvicorn main:socket_app --reload
```

The backend needs PostgreSQL. The easiest way is `docker compose up -d postgres` from the repo
root, which exposes it on `localhost:5433` (`POSTGRES_PORT`); then use
`DATABASE_URL=postgresql+asyncpg://encounter:encounter@localhost:5433/encounter`.

To leave the virtual environment:

```bash
deactivate
```

## Database migrations

The schema is defined in `db.py`, and every change to it is an Alembic migration in
`migrations/versions/`, applied in order by `alembic upgrade head` (the Docker setup runs this on
every start). To change the schema:

1. Edit the tables in `db.py`.
2. `alembic revision -m "describe the change"`, then write its `upgrade()` and `downgrade()`
   (or add `--autogenerate` to draft them from a database at the previous version).
3. Run the tests: they apply every migration to an empty database, and fail if the result
   doesn't match `db.py`.

Every table's `id` is a random UUID (`uuid4`, made in Python) in PostgreSQL's native `uuid` type;
the code handles them as strings. Clients never see a session's id: they know a session by its
`code`, the 8 hex characters players type and share. (The monster catalog cache is the one table
without an id: it's looked up by name.)

## Tests

The tests use a real PostgreSQL database (they empty it, so never point them at real data) and a
fake monster API, so they don't need internet access. They create their database,
`encounter_test`, on the server if it isn't there yet; with `docker compose up -d postgres`
running, that's all the setup there is:

```bash
pip install -r requirements-dev.txt
python -m pytest
```

To use another database, set `TEST_DATABASE_URL` (default
`postgresql+asyncpg://encounter:encounter@localhost:5433/encounter_test`). CI runs the same tests
against a Postgres service container.

## Accounts

Only DMs need an account: creating a session and taking the DM role require being logged in;
players join as guests. The account endpoints are in `auth_routes.py` (`/auth/signup`,
`/auth/login`, `/auth/logout`, `/auth/me`). Logging in sets an HttpOnly cookie holding a random
token; the database stores only its SHA-256 (`auth_sessions`). A login lasts 30 days, renewed at
most once a day while it's used. Passwords are hashed with Argon2 and need at least 8
characters including a number; five failed logins for an email within 15 minutes lock it for
the rest of that window. Sockets read the same cookie when they connect.

## Keeping sessions and saved encounters

A session belongs to the account that created it (`sessions.owner_user_id`) and never expires;
its owner sees it in `list_my_sessions` and can `delete_session` it, which sends
`session_deleted` to everyone still in it. Only sessions without an owner (from before accounts)
still expire after `SESSION_TTL_SECONDS`.

The DM can `save_encounter`: the monsters on the board (catalog entry, position, max HP) go into
the `encounters` table under a name, unique per account, so saving under the same name updates
it. `load_encounter` replaces a session's monsters with a saved encounter's, at full health;
players' tokens stay put, and a monster whose space a player's token holds is skipped (the reply
says how many). `list_encounters` and `delete_encounter` manage them.

## Combat

`combat.py` has the turn rules as plain functions: the order (highest initiative first, the DM's
tie-break, then placement order), who can act (anyone but a monster that's down), and the next
or previous turn (rounds count up past the last entry). A session has at most one combat
(`combats` table), first `rolling` (everyone fills in their initiative: the DM anyone's, a
player their own) and then `running`. `next_turn` and `previous_turn` name the turn they move
on from, so two clicks at once only move it once (`turn_changed`). Every change is broadcast as
`combat_changed`; players don't get monsters' initiative numbers. Monsters are numbered per kind
(`tokens.number`) so the order can tell them apart.

## Models

Structured data is passed around as pydantic models, not dicts, grouped by subject in the
`models/` package (`tokens.py`, `sessions.py`, `combat.py`, ...; see `models/__init__.py`). Each
file has what the server keeps, what clients send (validated before anything reaches the
database) and what clients are sent. Models become JSON only when they're sent: `handlers.as_json`
for socket messages, and FastAPI for HTTP responses. Dicts remain only as lookup tables (such as
token id to initiative) and for raw JSON from outside (the D&D API).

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
