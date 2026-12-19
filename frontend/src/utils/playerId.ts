const STORAGE_KEY = 'encounter-engine.player-id';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

let pageLoadId: string | undefined;

/** A random v4 UUID. crypto.randomUUID only exists on https/localhost, so LAN play over plain http needs the fallback. */
function randomUuid(): string {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * This browser's player id: created once and kept in localStorage, so reloading the page (or
 * opening another tab) is still the same player. Falls back to a per-page-load id if storage is blocked.
 */
export function getPlayerId(): string {
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored && UUID_PATTERN.test(stored)) return stored;
        const id = randomUuid();
        localStorage.setItem(STORAGE_KEY, id);
        return id;
    } catch {
        pageLoadId ??= randomUuid();
        return pageLoadId;
    }
}
