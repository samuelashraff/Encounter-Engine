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
