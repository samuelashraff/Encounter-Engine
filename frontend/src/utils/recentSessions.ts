const STORAGE_KEY = 'encounter-engine.recent-sessions';
const MAX_SESSIONS = 5;

export interface RecentSession {
    /** The session's code (what players join with). */
    code: string;
    title: string;
    /** When this browser last opened the session (ms since epoch). */
    visitedAt: number;
}

function isRecentSession(value: unknown): value is RecentSession {
    const v = value as RecentSession;
    return !!v && typeof v.code === 'string' && typeof v.title === 'string' && typeof v.visitedAt === 'number';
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
export function rememberSession(code: string, title: string) {
    save([{ code, title, visitedAt: Date.now() }, ...getRecentSessions().filter((s) => s.code !== code)]);
}

/** Drop a session from the list, e.g. because it has expired. */
export function forgetSession(code: string) {
    save(getRecentSessions().filter((s) => s.code !== code));
}
