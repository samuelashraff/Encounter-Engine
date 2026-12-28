/**
 * Who may do what with tokens. Mirrors backend/permissions.py so the board only offers what
 * the server will accept: the DM runs monsters and combat, and can move or remove any token;
 * players move only their own token (anywhere), set their own initiative and end their own
 * turn; without a role you can only watch.
 */
import type { Member, Token } from '../types/events';

export function isDm(you: Member | null): boolean {
    return you?.role === 'dm';
}

export function canMove(you: Member | null, token: Token): boolean {
    if (!you) return false;
    return you.role === 'dm' || (token.kind === 'player' && token.owner === you.id);
}

/** The DM can change anyone's HP; a player only their own. */
export function canEditHp(you: Member | null, token: Token): boolean {
    if (!you) return false;
    return you.role === 'dm' || (token.kind === 'player' && token.owner === you.id);
}

/** The DM sets anyone's initiative; a player only their own. */
export function canSetInitiative(you: Member | null, token: Token): boolean {
    return canEditHp(you, token);
}

/** Moving to the next turn: the DM, or the player whose turn it is (`token`). */
export function canEndTurn(you: Member | null, token: Token | undefined): boolean {
    if (!you || !token) return isDm(you);
    return you.role === 'dm' || (token.kind === 'player' && token.owner === you.id);
}

/** Removing tokens, adding monsters, and running combat are the DM's job. */
export const canRemove = isDm;
export const canAddMonsters = isDm;
export const canRunCombat = isDm;
