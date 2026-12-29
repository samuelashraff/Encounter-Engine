/**
 * Combat helpers. canAct and upNext mirror the turn rules in backend/combat.py (the server
 * decides whose turn it is; these only label the turn order).
 */
import type { Combat, Token } from '../types/events';
import { healthOf } from './hp';

/** Initiatives the server accepts (backend/models/combat.py): only a sanity limit. */
export const MIN_INITIATIVE = -99;
export const MAX_INITIATIVE = 99;

/** Whether a token gets its turn: anyone but a monster that's down (players at 0 HP still do). */
export function canAct(token: Token): boolean {
    return !(token.kind === 'monster' && healthOf(token.hp) === 'down');
}

/** The tokens in turn order, and those without an initiative yet (as the server lists them). */
export function combatEntries(combat: Combat, tokens: Token[]): { ordered: Token[]; unrolled: Token[] } {
    const byId = new Map(tokens.map((t) => [t.id, t]));
    const pick = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? []);
    return { ordered: pick(combat.order), unrolled: pick(combat.unrolled) };
}

/** Whose turn comes after the current one (skipping those who can't act), or null. */
export function upNext(turn: string | null, ordered: Token[]): string | null {
    const here = ordered.findIndex((t) => t.id === turn);
    if (here < 0) return null;
    for (let distance = 1; distance < ordered.length; distance++) {
        const token = ordered[(here + distance) % ordered.length];
        if (canAct(token)) return token.id;
    }
    return null;
}

/** How many monsters of each kind are in the session (by catalog index). */
export function monsterCounts(tokens: Token[]): Map<string, number> {
    const counts = new Map<string, number>();
    for (const t of tokens) {
        if (t.kind === 'monster') counts.set(t.monster.index, (counts.get(t.monster.index) ?? 0) + 1);
    }
    return counts;
}

/**
 * A monster's number, worth showing only when there are two or more of its kind (so a lone
 * goblin is just "Goblin"); null otherwise, and for players.
 */
export function shownNumber(token: Token, counts: Map<string, number>): number | null {
    if (token.kind !== 'monster' || token.number === null) return null;
    return (counts.get(token.monster.index) ?? 0) > 1 ? token.number : null;
}

/** "Goblin 2", "Goblin", or the character's name. */
export function tokenName(token: Token, counts: Map<string, number>): string {
    if (token.kind === 'player') return token.name;
    const number = shownNumber(token, counts);
    return number === null ? token.monster.name : `${token.monster.name} ${number}`;
}

/** A typed initiative: a whole number the server accepts, null for an empty box, undefined if invalid. */
export function parseInitiative(text: string): number | null | undefined {
    const trimmed = text.trim();
    if (trimmed === '') return null;
    if (!/^[-−]?\d+$/.test(trimmed)) return undefined;
    const value = Number(trimmed.replace('−', '-'));
    return value >= MIN_INITIATIVE && value <= MAX_INITIATIVE ? value : undefined;
}
