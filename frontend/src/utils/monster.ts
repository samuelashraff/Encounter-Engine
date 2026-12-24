import { DND_API_URL } from '../config';
import type { Monster, MonsterSize } from '../types/monster';

/** Drag-and-drop data type for a monster dragged from the toolbox; the payload is its index. */
export const MONSTER_DRAG_TYPE = 'application/x-encounter-monster';

// While dragging, the browser only reveals the data's *types*, not their values (those arrive
// on drop). So the monster's footprint also travels as a type name, letting the board
// highlight the right number of squares before the drop. Browsers lowercase type names.
const SQUARES_DRAG_TYPE_PREFIX = 'application/x-encounter-squares-';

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

// How many squares wide (and tall) each size covers on the grid, per the D&D rules.
// Tiny creatures share squares; they get one square but are drawn smaller.
const SQUARES_BY_SIZE: Record<MonsterSize, number> = {
    tiny: 1, small: 1, medium: 1, large: 2, huge: 3, gargantuan: 4,
};

/** The width (and height) of a monster's token, in squares. */
export function monsterSquares(monster: Monster): number {
    return (monster.size && SQUARES_BY_SIZE[monster.size]) || 1;
}

/** Fill in the drag data for a monster dragged from the panel onto the board. */
export function setMonsterDragData(dataTransfer: DataTransfer, monster: Monster) {
    // Only the index is needed to place it; the server looks up the monster's details itself.
    dataTransfer.setData(MONSTER_DRAG_TYPE, monster.index);
    const squares = monsterSquares(monster);
    dataTransfer.setData(`${SQUARES_DRAG_TYPE_PREFIX}${squares}`, String(squares));
}

/** The footprint (in squares) of the monster being dragged in; available during dragover. */
export function draggedMonsterSquares(dataTransfer: DataTransfer): number {
    const type = Array.from(dataTransfer.types).find((t) => t.startsWith(SQUARES_DRAG_TYPE_PREFIX));
    const squares = type ? Number(type.slice(SQUARES_DRAG_TYPE_PREFIX.length)) : NaN;
    return Number.isInteger(squares) && squares > 0 ? squares : 1;
}
