"""Runtime configuration, read from environment variables (and backend/.env if present)."""
from os import getenv

from dotenv import load_dotenv

load_dotenv()

REDIS_URL = getenv("REDIS_URL", "redis://redis:6379")

# Frontend origins allowed to call the API and open sockets (comma-separated).
ALLOWED_ORIGINS = [
    origin.strip()
    for origin in getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",")
    if origin.strip()
]
