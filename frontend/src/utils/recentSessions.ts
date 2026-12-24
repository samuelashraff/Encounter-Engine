const STORAGE_KEY = 'encounter-engine.recent-sessions';
const MAX_SESSIONS = 5;

export interface RecentSession {
    id: string;
    title: string;
    /** When this browser last opened the session (ms since epoch). */
    visitedAt: number;
}

function isRecentSession(value: unknown): value is RecentSession {
    const v = value as RecentSession;
    return !!v && typeof v.id === 'string' && typeof v.title === 'string' && typeof v.visitedAt === 'number';
}

/**
 * Sessions this browser has opened, most recent first. Kept only in localStorage, as a
 * convenience for getting back in: an empty list if storage is blocked or holds junk.
 */
export function getRecentSessions(): RecentSession[] {
    try {
        const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
        return Array.isArray(parsed) ? parsed.filter(isRecentSession).slice(0, MAX_SESSIONS) : [];
    } catch {
        return [];
    }
}

function save(sessions: RecentSession[]) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, MAX_SESSIONS)));
    } catch {
        // Storage blocked or full: the list is only a convenience.
    }
}

/** Put a session at the top of the list (call after joining it). */
export function rememberSession(id: string, title: string) {
    save([{ id, title, visitedAt: Date.now() }, ...getRecentSessions().filter((s) => s.id !== id)]);
}

/** Drop a session from the list, e.g. because it has expired. */
export function forgetSession(id: string) {
    save(getRecentSessions().filter((s) => s.id !== id));
}
