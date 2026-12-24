import { useEffect, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import type Konva from 'konva';
import { IconButton, Tooltip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import FitScreenRounded from '@mui/icons-material/FitScreenRounded';
import RemoveRounded from '@mui/icons-material/RemoveRounded';
import '../styles/CombatGrid.css';
import type { BoardSize, Token } from '../types/events';
import type { Monster } from '../types/monster';
import { Stage, Layer, Image, Group, Circle, Text, Rect, Shape } from 'react-konva';
import useImage from 'use-image';
import { useElementSize } from '../hooks/useElementSize';
import { useSnackbar } from '../context/useSnackbar';
import { theme } from '../theme';
import {
    MONSTER_DRAG_TYPE, draggedMonsterSquares, monsterImageUrl, monsterInitials, monsterSquares,
} from '../utils/monster';

// Positions are in grid squares; this is how big a square is at 100% zoom.
const CELL_SIZE = 64;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 1.25; // per click of the zoom buttons

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The squares a token covers: its top-left square (0-based column and row) and its width
 * and height in squares (1 for Medium and smaller, 2 for Large, 3 Huge, 4 Gargantuan).
 */
interface Footprint {
    col: number;
    row: number;
    squares: number;
}

/**
 * Where a token `squares` wide, centred at (x, y) in squares, lands: on the nearest whole
 * squares, kept on the board. A 1-square token's centre ends up mid-square; a 2x2 token's
 * on a grid intersection.
 */
function footprintAt(board: BoardSize, x: number, y: number, squares: number): Footprint {
    return {
        col: clamp(Math.round(x - squares / 2), 0, Math.max(0, board.cols - squares)),
        row: clamp(Math.round(y - squares / 2), 0, Math.max(0, board.rows - squares)),
        squares,
    };
}

/** The centre of a footprint, in squares: the position the server stores for the token. */
function centreOf(footprint: Footprint) {
    return { x: footprint.col + footprint.squares / 2, y: footprint.row + footprint.squares / 2 };
}

/**
 * Whether a footprint is clear of every token except `ignoreId` (the one being moved). Tokens
 * can't share squares; touching along an edge or at a corner is fine. Same rule as the
 * server's require_free_space (backend/handlers.py), which has the final say.
 */
function isFree(footprint: Footprint, tokens: Token[], ignoreId?: string): boolean {
    const { x, y } = centreOf(footprint);
    return tokens.every((token) => {
        if (token.id === ignoreId) return true;
        const reach = (footprint.squares + monsterSquares(token.monster)) / 2 - 1e-9;
        return Math.abs(x - token.x) >= reach || Math.abs(y - token.y) >= reach;
    });
}

/** The highlighted landing spot while dragging; `blocked` when other tokens are in the way. */
interface Target extends Footprint {
    blocked: boolean;
}

/** How big a token is drawn, in board pixels: its squares less a small margin so the grid lines
 * stay visible around it. Tiny creatures share squares, so they're drawn smaller than one. */
function tokenPixels(monster: Monster): number {
    if (monster.size === 'tiny') return Math.round(CELL_SIZE * 0.6);
    return monsterSquares(monster) * CELL_SIZE - 4;
}

/** Where the pointer was in the browser window when an event happened (mouse, pen or touch). */
function clientPoint(evt: Event): { x: number; y: number } | null {
    if (evt instanceof MouseEvent) return { x: evt.clientX, y: evt.clientY }; // includes PointerEvent
    if (typeof TouchEvent !== 'undefined' && evt instanceof TouchEvent && evt.changedTouches.length > 0) {
        return { x: evt.changedTouches[0].clientX, y: evt.changedTouches[0].clientY };
    }
    return null;
}

interface CombatGridProps {
    board: BoardSize;
    tokens: Token[];
    onPlaceMonster: (monsterIndex: string, x: number, y: number) => void;
    onMoveToken: (id: string, x: number, y: number) => void;
    onRemoveToken: (id: string) => void;
}

interface MonsterTokenProps {
    token: Token;
    board: BoardSize;
    onDragStart: () => void;
    /** Where the token would land if dropped now. */
    onDragMove: (token: Token, footprint: Footprint, evt: Event) => void;
    /** Dropped: `node` is the dragged token, for settling it in place or sending it back. */
    onDragEnd: (token: Token, footprint: Footprint, node: Konva.Node, evt: Event) => void;
}

/** A monster on the board: its image, or an initials disc if it has none or the image fails. */
function MonsterToken({ token, board, onDragStart, onDragMove, onDragEnd }: MonsterTokenProps) {
    const src = monsterImageUrl(token.monster);
    const [image, status] = useImage(src ?? '');
    const showImage = src && status !== 'failed';
    const squares = monsterSquares(token.monster);
    const size = tokenPixels(token.monster);

    // Where the token would land, from its centre while it's being dragged.
    const landingOf = (node: Konva.Node) =>
        footprintAt(board, node.x() / CELL_SIZE, node.y() / CELL_SIZE, squares);

    return (
        <Group
            // The group's position is the token's centre, in board pixels.
            x={token.x * CELL_SIZE}
            y={token.y * CELL_SIZE}
            offsetX={size / 2}
            offsetY={size / 2}
            draggable
            onDragStart={onDragStart}
            onDragMove={(e) => {
                // Follow the pointer freely, keeping the whole token on the board; it snaps when dropped.
                const node = e.target;
                const half = (squares / 2) * CELL_SIZE;
                node.x(clamp(node.x(), half, board.cols * CELL_SIZE - half));
                node.y(clamp(node.y(), half, board.rows * CELL_SIZE - half));
                onDragMove(token, landingOf(node), e.evt);
            }}
            onDragEnd={(e) => onDragEnd(token, landingOf(e.target), e.target, e.evt)}
        >
            {showImage ? (
                <Image image={image} width={size} height={size} />
            ) : (
                <>
                    <Circle
                        x={size / 2}
                        y={size / 2}
                        radius={size / 2 - 2}
                        fill={theme.palette.board.token}
                        stroke={theme.palette.error.light} // red marks a monster
                        strokeWidth={3}
                    />
                    <Text
                        text={monsterInitials(token.monster.name)}
                        width={size}
                        height={size}
                        align="center"
                        verticalAlign="middle"
                        fontSize={Math.round(size * 0.36)}
                        fontStyle="bold"
                        fill={theme.palette.text.primary}
                    />
                </>
            )}
        </Group>
    );
}

/**
 * The shared board. Everyone sees the same board (positions are in grid squares), but each
 * player has their own camera: drag empty space to pan, use the mouse wheel or the zoom
 * buttons to zoom. Tokens cover as many squares as their creature's size, snap to whole
 * squares and can't share squares. While one is being dragged (or a monster dragged in from
 * the panel) the squares it would land on are highlighted, gold if free and red if taken, and
 * a drop zone for removing tokens appears.
 */
export default function CombatGrid({ board, tokens, onPlaceMonster, onMoveToken, onRemoveToken }: CombatGridProps) {
    const showSnackbar = useSnackbar();
    const containerRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<Konva.Stage>(null);
    const trashRef = useRef<HTMLDivElement>(null);
    const { width, height } = useElementSize(containerRef);
    const boardWidth = board.cols * CELL_SIZE;
    const boardHeight = board.rows * CELL_SIZE;

    // The camera is managed by Konva directly (dragging / zooming), so React never resets it;
    // `zoom` only mirrors the scale for the zoom readout.
    const [zoom, setZoom] = useState(1);
    const [draggingToken, setDraggingToken] = useState(false);
    const [overTrash, setOverTrash] = useState(false);
    const [target, setTarget] = useState<Target | null>(null);

    /** Highlight where a dragged token (or monster from the panel) would land. */
    function showTarget(footprint: Footprint | null, ignoreId?: string) {
        const next = footprint && { ...footprint, blocked: !isFree(footprint, tokens, ignoreId) };
        // Drag events fire constantly; only re-render when the highlight actually changes.
        setTarget((prev) =>
            prev && next && prev.col === next.col && prev.row === next.row
                && prev.squares === next.squares && prev.blocked === next.blocked ? prev : next);
    }

    /** Zoom to `level`, keeping the board point under `focus` (stage pixels) where it is. */
    function zoomTo(level: number, focus: { x: number; y: number }) {
        const stage = stageRef.current;
        if (!stage) return;
        const oldZoom = stage.scaleX();
        const newZoom = clamp(level, MIN_ZOOM, MAX_ZOOM);
        const pointOnBoard = { x: (focus.x - stage.x()) / oldZoom, y: (focus.y - stage.y()) / oldZoom };
        stage.scale({ x: newZoom, y: newZoom });
        stage.position({ x: focus.x - pointOnBoard.x * newZoom, y: focus.y - pointOnBoard.y * newZoom });
        setZoom(newZoom);
    }

    /** Show the whole board, centred, at a zoom between `min` and `max`. */
    function frameBoard(min: number, max: number) {
        const stage = stageRef.current;
        if (!stage || width === 0 || height === 0) return;
        const newZoom = clamp(Math.min(width / boardWidth, height / boardHeight) * 0.95, min, max);
        stage.scale({ x: newZoom, y: newZoom });
        stage.position({ x: (width - boardWidth * newZoom) / 2, y: (height - boardHeight * newZoom) / 2 });
        setZoom(newZoom);
    }

    // Start with the whole board in view (between 50% and 100% zoom), once per board size.
    const framedBoard = useRef<string | null>(null);
    useEffect(() => {
        const boardKey = `${board.cols}x${board.rows}`;
        if (!stageRef.current || width === 0 || height === 0 || framedBoard.current === boardKey) return;
        framedBoard.current = boardKey;
        frameBoard(0.5, 1);
        // frameBoard only reads the values listed here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [width, height, board.cols, board.rows]);

    // Zoom around the pointer. exp() keeps it smooth for both mouse wheels and trackpads.
    function handleWheel(e: Konva.KonvaEventObject<WheelEvent>) {
        e.evt.preventDefault();
        const stage = stageRef.current;
        const pointer = stage?.getPointerPosition();
        if (!stage || !pointer) return;
        zoomTo(stage.scaleX() * Math.exp(-e.evt.deltaY * 0.0015), pointer);
    }

    function zoomByStep(factor: number) {
        const stage = stageRef.current;
        if (stage) zoomTo(stage.scaleX() * factor, { x: width / 2, y: height / 2 });
    }

    /** Where a monster dragged in from the panel would land: centred on the pointer. */
    function landingUnderPointer(e: ReactDragEvent<HTMLDivElement>): Footprint | null {
        const stage = stageRef.current;
        if (!stage) return null;
        stage.setPointersPositions(e.nativeEvent);
        const point = stage.getRelativePointerPosition(); // board pixels, accounting for pan/zoom
        if (!point) return null;
        return footprintAt(board, point.x / CELL_SIZE, point.y / CELL_SIZE, draggedMonsterSquares(e.dataTransfer));
    }

    // Monsters dragged in from the panel (HTML drag and drop, not Konva).
    function handleDragOver(e: ReactDragEvent<HTMLDivElement>) {
        if (!e.dataTransfer.types.includes(MONSTER_DRAG_TYPE)) return;
        e.preventDefault(); // allows the drop
        showTarget(landingUnderPointer(e));
    }

    function handleDragLeave(e: ReactDragEvent<HTMLDivElement>) {
        // Moving onto a child element (the zoom controls, say) is still over the board.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) showTarget(null);
    }

    function handleDrop(e: ReactDragEvent<HTMLDivElement>) {
        showTarget(null);
        const monsterIndex = e.dataTransfer.getData(MONSTER_DRAG_TYPE);
        if (!monsterIndex) return;
        e.preventDefault();
        const footprint = landingUnderPointer(e);
        if (!footprint) return;
        if (!isFree(footprint, tokens)) {
            showSnackbar('That space is already taken.', 'error');
            return;
        }
        const { x, y } = centreOf(footprint);
        onPlaceMonster(monsterIndex, x, y);
    }

    // Measured at the time, so it's right whatever the layout is doing.
    function isOverTrash(evt: Event): boolean {
        const point = clientPoint(evt);
        const rect = trashRef.current?.getBoundingClientRect();
        return !!point && !!rect
            && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
    }

    function handleTokenDragMove(token: Token, footprint: Footprint, evt: Event) {
        setOverTrash(isOverTrash(evt));
        showTarget(footprint, token.id);
    }

    // Dropped over the drop zone: remove it. On free squares: move there. Otherwise it goes back.
    function handleTokenDragEnd(token: Token, footprint: Footprint, node: Konva.Node, evt: Event) {
        const remove = isOverTrash(evt);
        setDraggingToken(false);
        setOverTrash(false);
        showTarget(null);
        if (remove) {
            onRemoveToken(token.id);
        } else if (isFree(footprint, tokens, token.id)) {
            // Settle in place right away. If it lands where it started, its position props
            // don't change, so React wouldn't move it back there.
            const { x, y } = centreOf(footprint);
            node.position({ x: x * CELL_SIZE, y: y * CELL_SIZE });
            onMoveToken(token.id, x, y);
        } else {
            // Slide back to where it was; its props never changed, so React won't do it.
            node.to({ x: token.x * CELL_SIZE, y: token.y * CELL_SIZE, duration: 0.15 });
        }
    }

    return (
        <div
            ref={containerRef}
            className="combatgrid-root"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
        >
            <Stage ref={stageRef} width={width} height={height} draggable onWheel={handleWheel}>
                {/* The board and its grid never change during a drag, so they get their own layer. */}
                <Layer listening={false}>
                    <Rect
                        width={boardWidth}
                        height={boardHeight}
                        fill={theme.palette.board.main}
                        stroke={theme.palette.board.edge}
                        strokeWidth={2}
                    />
                    <Shape
                        // All the grid lines as one path; 1px wide at any zoom.
                        sceneFunc={(ctx, shape) => {
                            ctx.beginPath();
                            for (let col = 1; col < board.cols; col++) {
                                ctx.moveTo(col * CELL_SIZE, 0);
                                ctx.lineTo(col * CELL_SIZE, boardHeight);
                            }
                            for (let row = 1; row < board.rows; row++) {
                                ctx.moveTo(0, row * CELL_SIZE);
                                ctx.lineTo(boardWidth, row * CELL_SIZE);
                            }
                            ctx.strokeShape(shape);
                        }}
                        stroke={theme.palette.board.grid}
                        strokeWidth={1}
                        strokeScaleEnabled={false}
                    />
                </Layer>
                <Layer>
                    {target && !overTrash && (
                        <Rect
                            // Gold where it can land, red where other tokens are in the way.
                            x={target.col * CELL_SIZE}
                            y={target.row * CELL_SIZE}
                            width={target.squares * CELL_SIZE}
                            height={target.squares * CELL_SIZE}
                            fill={alpha(target.blocked ? theme.palette.error.light : theme.palette.primary.main, 0.16)}
                            stroke={alpha(target.blocked ? theme.palette.error.light : theme.palette.primary.main, 0.7)}
                            strokeWidth={2}
                            strokeScaleEnabled={false}
                            cornerRadius={4}
                            listening={false}
                        />
                    )}
                    {tokens.map((token) => (
                        <MonsterToken
                            key={token.id}
                            token={token}
                            board={board}
                            onDragStart={() => setDraggingToken(true)}
                            onDragMove={handleTokenDragMove}
                            onDragEnd={handleTokenDragEnd}
                        />
                    ))}
                </Layer>
            </Stage>

            {draggingToken && (
                <div ref={trashRef} className={overTrash ? 'board-trash is-over' : 'board-trash'}>
                    <DeleteOutlineRounded fontSize="small" aria-hidden="true" />
                    <span>Drop here to remove</span>
                </div>
            )}

            <div className="board-zoom" role="group" aria-label="Zoom">
                <Tooltip title="Zoom out">
                    <IconButton aria-label="Zoom out" onClick={() => zoomByStep(1 / ZOOM_STEP)}>
                        <RemoveRounded fontSize="small" />
                    </IconButton>
                </Tooltip>
                <span className="board-zoom-level">{Math.round(zoom * 100)}%</span>
                <Tooltip title="Zoom in">
                    <IconButton aria-label="Zoom in" onClick={() => zoomByStep(ZOOM_STEP)}>
                        <AddRounded fontSize="small" />
                    </IconButton>
                </Tooltip>
                <span className="board-zoom-divider" aria-hidden="true" />
                <Tooltip title="Fit board to screen">
                    <IconButton aria-label="Fit board to screen" onClick={() => frameBoard(MIN_ZOOM, MAX_ZOOM)}>
                        <FitScreenRounded fontSize="small" />
                    </IconButton>
                </Tooltip>
            </div>
        </div>
    );
}
