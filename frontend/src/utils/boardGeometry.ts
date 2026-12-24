/**
 * Board geometry: the board and the starting area, where tokens land, and whether they may.
 * Mirrors backend/board.py (same rules, same messages); the server has the final say.
 *
 * Everything on the Konva stage is laid out in "board pixels": the combat board's top-left
 * corner is (0, 0), one grid square is CELL_SIZE. The starting area sits above the board,
 * left-aligned, with one square's gap between them. Token positions are in squares within
 * their zone and mark the token's centre.
 */
import type { BoardSize, Token, Zone } from '../types/events';
import { monsterSquares } from './monster';

/** How big a grid square is at 100% zoom. */
export const CELL_SIZE = 64;

/** Slots in the starting area. Keep in step with BENCH_SLOTS in backend/board.py. */
export const BENCH_SLOTS = 7;

/** The starting area, in board pixels. */
export const BENCH = {
    left: 0,
    top: -2 * CELL_SIZE,
    width: BENCH_SLOTS * CELL_SIZE,
    height: CELL_SIZE,
} as const;

/** Room above the starting area for its label. */
export const BENCH_LABEL_HEIGHT = 28;

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The squares a token covers: its zone, its top-left square there (0-based column and row) and
 * its width and height in squares (1 for Medium and smaller, 2 Large, 3 Huge, 4 Gargantuan).
 */
export interface Footprint {
    zone: Zone;
    col: number;
    row: number;
    squares: number;
}

/** How many squares wide (and tall) a token is. Player tokens are always one. */
export function tokenSquares(token: Token): number {
    return token.kind === 'monster' ? monsterSquares(token.monster) : 1;
}

/** How big a token is drawn, in board pixels: its squares less a small margin so the grid
 * lines stay visible around it. Tiny creatures share squares, so they're drawn smaller. */
export function tokenPixels(token: Token): number {
    if (token.kind === 'monster' && token.monster.size === 'tiny') return Math.round(CELL_SIZE * 0.6);
    return tokenSquares(token) * CELL_SIZE - 4;
}

function zoneOrigin(zone: Zone) {
    return zone === 'board' ? { x: 0, y: 0 } : { x: BENCH.left, y: BENCH.top };
}

function zoneSize(board: BoardSize, zone: Zone) {
    return zone === 'board' ? { cols: board.cols, rows: board.rows } : { cols: BENCH_SLOTS, rows: 1 };
}

/** A position (in squares, within `zone`) in board pixels. */
export function toPixels(zone: Zone, x: number, y: number) {
    const origin = zoneOrigin(zone);
    return { x: origin.x + x * CELL_SIZE, y: origin.y + y * CELL_SIZE };
}

/** The centre of a footprint, in squares within its zone: the position the server stores. */
export function centreOf(footprint: Footprint) {
    return { x: footprint.col + footprint.squares / 2, y: footprint.row + footprint.squares / 2 };
}

/**
 * Where a token `squares` wide whose centre is at board pixel (px, py) would land: in the
 * starting area if it's nearer that than the board, otherwise on the board; on the nearest
 * whole squares, kept within the zone.
 */
export function landingAt(board: BoardSize, px: number, py: number, squares: number): Footprint {
    // Halfway between the starting area's bottom edge and the board's top edge (y = 0).
    const gapMiddle = (BENCH.top + BENCH.height) / 2;
    const zone: Zone = py < gapMiddle ? 'bench' : 'board';
    const origin = zoneOrigin(zone);
    const { cols, rows } = zoneSize(board, zone);
    const x = (px - origin.x) / CELL_SIZE;
    const y = (py - origin.y) / CELL_SIZE;
    return {
        zone,
        col: clamp(Math.round(x - squares / 2), 0, Math.max(0, cols - squares)),
        row: clamp(Math.round(y - squares / 2), 0, Math.max(0, rows - squares)),
        squares,
    };
}

/**
 * Why a token of `kind` can't land on `footprint`, or null if it can. `ignoreId` is the token
 * being moved (it never blocks itself). Same rules and messages as backend/board.py.
 */
export function blockedReason(footprint: Footprint, kind: Token['kind'], tokens: Token[], ignoreId?: string): string | null {
    if (footprint.zone === 'bench' && kind !== 'player') {
        return 'Only player tokens can wait in the starting area.';
    }
    const { x, y } = centreOf(footprint);
    const taken = tokens.some((token) => {
        if (token.id === ignoreId || token.zone !== footprint.zone) return false;
        const reach = (footprint.squares + tokenSquares(token)) / 2 - 1e-9;
        return Math.abs(x - token.x) < reach && Math.abs(y - token.y) < reach;
    });
    return taken ? 'That space is already taken.' : null;
}
