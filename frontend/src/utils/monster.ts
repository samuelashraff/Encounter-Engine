import { DND_API_URL } from '../config';
import type { Monster } from '../types/monster';

/** Drag-and-drop data type for a monster dragged from the toolbox; the payload is its index. */
export const MONSTER_DRAG_TYPE = 'application/x-encounter-monster';

export function monsterImageUrl(monster: Monster): string | undefined {
    return monster.image ? `${DND_API_URL}${monster.image}` : undefined;
}

/** Up to two initials, used as a stand-in token when a monster has no usable image. */
export function monsterInitials(name: string): string {
    const words = name.split(/[\s,()/-]+/).filter(Boolean);
    return words.slice(0, 2).map((word) => word[0].toUpperCase()).join('') || '?';
}

const CR_FRACTIONS: Record<number, string> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' };

export function formatChallengeRating(cr: number): string {
    return CR_FRACTIONS[cr] ?? String(cr);
}
