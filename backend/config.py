"""Runtime configuration, read from environment variables (and backend/.env if present)."""
from os import getenv

from dotenv import load_dotenv

load_dotenv()

# The PostgreSQL database (SQLAlchemy URL, asyncpg driver). The default suits docker-compose.
DATABASE_URL = getenv("DATABASE_URL", "postgresql+asyncpg://encounter:encounter@postgres:5432/encounter")

# Frontend origins allowed to call the API and open sockets (comma-separated).
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]

# Send the login cookie over HTTPS only. Set COOKIE_SECURE=true once the app is served over
# HTTPS; it must stay false for plain-http local and LAN play, or browsers won't send it.
COOKIE_SECURE = getenv("COOKIE_SECURE", "false").lower() == "true"

# Sessions without an owner (from before accounts) expire after this long without any
# activity (default: 24 hours). Sessions created by an account are kept until deleted.
SESSION_TTL_SECONDS = int(getenv("SESSION_TTL_SECONDS", str(24 * 60 * 60)))
