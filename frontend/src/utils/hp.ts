import type { HitPoints, Token } from '../types/events';

/** The server's upper limit for HP (backend/models/hit_points.py), only a sanity check. */
export const MAX_HP = 9999;

/** A whole number typed into an HP field, if it's between `min` and `max`; otherwise null. */
export function parseWholeNumber(text: string, min: number, max: number): number | null {
    if (!/^\d+$/.test(text.trim())) return null;
    const value = Number(text);
    return value >= min && value <= max ? value : null;
}

/**
 * How a token is doing, as far as this viewer can tell. "bloodied" (at or below half HP) needs
 * the numbers, so players never see it for monsters: the server only tells them "down" or not.
 */
export type Health = 'healthy' | 'bloodied' | 'down' | 'unknown';

/** Whether this viewer may see the token's actual numbers. */
export function isKnownHp(hp: Token['hp']): hp is HitPoints {
    return hp !== null && 'current' in hp;
}

export function healthOf(hp: Token['hp']): Health {
    if (hp === null) return 'unknown';
    if (!isKnownHp(hp)) return hp.down ? 'down' : 'healthy';
    if (hp.current <= 0) return 'down';
    return hp.current <= hp.max / 2 ? 'bloodied' : 'healthy';
}

export const HEALTH_LABELS: Record<Health, string> = {
    healthy: 'Healthy',
    bloodied: 'Bloodied',
    down: 'Down',
    unknown: 'HP not set',
};
