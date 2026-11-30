/**
 * Backend (REST + Socket.IO) base URL. Set VITE_BACKEND_URL to override; otherwise assume the
 * backend runs on port 8000 of whichever host served this page, so LAN play works without config.
 */
export const BACKEND_URL: string =
    import.meta.env.VITE_BACKEND_URL || `${window.location.protocol}//${window.location.hostname}:8000`;

/** Base URL for monster images served by the D&D 5e API. */
export const DND_API_URL = 'https://www.dnd5eapi.co';
