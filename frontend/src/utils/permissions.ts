/**
 * Who may do what with tokens. Mirrors backend/permissions.py so the board only offers what
 * the server will accept: the DM runs monsters and can move or remove any token; players move
 * only their own token (anywhere); without a role you can only watch.
 */
import type { Member, Token } from '../types/events';

export function isDm(you: Member | null): boolean {
    return you?.role === 'dm';
}

export function canMove(you: Member | null, token: Token): boolean {
    if (!you) return false;
    return you.role === 'dm' || (token.kind === 'player' && token.owner === you.id);
}

/** Removing tokens, and adding monsters, is the DM's job. */
export const canRemove = isDm;
export const canAddMonsters = isDm;
