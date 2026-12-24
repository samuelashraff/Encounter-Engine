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
import { Stage, Layer, Image, Group, Circle, Text, Rect, Shape } from 'react-konva';
import useImage from 'use-image';
import { useElementSize } from '../hooks/useElementSize';
import { theme } from '../theme';
import { MONSTER_DRAG_TYPE, monsterImageUrl, monsterInitials } from '../utils/monster';

// Positions are in grid squares; this is how big a square is at 100% zoom. Tokens fill one
// square, less a small margin so the grid lines stay visible around them.
const CELL_SIZE = 64;
const TOKEN_SIZE = CELL_SIZE - 4;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 1.25; // per click of the zoom buttons

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A grid square, by column and row (0-based). */
interface Square {
    col: number;
    row: number;
}

/** The square containing a point given in squares, clamped onto the board. */
function squareAt(board: BoardSize, x: number, y: number): Square {
    return {
        col: clamp(Math.floor(x), 0, board.cols - 1),
        row: clamp(Math.floor(y), 0, board.rows - 1),
    };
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
    /** The square the token would land in if dropped now. */
    onDragMove: (square: Square, evt: Event) => void;
    onDragEnd: (id: string, square: Square, evt: Event) => void;
}

/** A monster on the board: its image, or an initials disc if it has none or the image fails. */
function MonsterToken({ token, board, onDragStart, onDragMove, onDragEnd }: MonsterTokenProps) {
    const src = monsterImageUrl(token.monster);
    const [image, status] = useImage(src ?? '');
    const showImage = src && status !== 'failed';

    // The token's centre, in squares, while it's being dragged.
    const centreOf = (node: Konva.Node) => ({ x: node.x() / CELL_SIZE, y: node.y() / CELL_SIZE });

    return (
        <Group
            // The group's position is the token's centre, in board pixels.
            x={token.x * CELL_SIZE}
            y={token.y * CELL_SIZE}
            offsetX={TOKEN_SIZE / 2}
            offsetY={TOKEN_SIZE / 2}
            draggable
            onDragStart={onDragStart}
            onDragMove={(e) => {
                // Follow the pointer freely (kept on the board); it snaps when dropped.
                const node = e.target;
                node.x(clamp(node.x(), 0, board.cols * CELL_SIZE));
                node.y(clamp(node.y(), 0, board.rows * CELL_SIZE));
                const { x, y } = centreOf(node);
                onDragMove(squareAt(board, x, y), e.evt);
            }}
            onDragEnd={(e) => {
                const node = e.target;
                const { x, y } = centreOf(node);
                const square = squareAt(board, x, y);
                // Settle on the square's centre right away. If it's the square the token started
                // in, its position props don't change, so React wouldn't move it back there.
                node.position({ x: (square.col + 0.5) * CELL_SIZE, y: (square.row + 0.5) * CELL_SIZE });
                onDragEnd(token.id, square, e.evt);
            }}
        >
            {showImage ? (
                <Image image={image} width={TOKEN_SIZE} height={TOKEN_SIZE} />
            ) : (
                <>
                    <Circle
                        x={TOKEN_SIZE / 2}
                        y={TOKEN_SIZE / 2}
                        radius={TOKEN_SIZE / 2 - 2}
                        fill={theme.palette.board.token}
                        stroke={theme.palette.error.light} // red marks a monster
                        strokeWidth={3}
                    />
                    <Text
                        text={monsterInitials(token.monster.name)}
                        width={TOKEN_SIZE}
                        height={TOKEN_SIZE}
                        align="center"
                        verticalAlign="middle"
                        fontSize={22}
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
 * buttons to zoom. Tokens snap to the centre of a square; while one is being dragged (or a
 * monster dragged in from the panel) the square it will land in is highlighted, and a drop
 * zone for removing tokens appears.
 */
export default function CombatGrid({ board, tokens, onPlaceMonster, onMoveToken, onRemoveToken }: CombatGridProps) {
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
    const [targetSquare, setTargetSquare] = useState<Square | null>(null);

    // Drag events fire constantly; only re-render when the highlighted square actually changes.
    function showTarget(square: Square | null) {
        setTargetSquare((prev) =>
            prev && square && prev.col === square.col && prev.row === square.row ? prev : square);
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

    /** The square under the pointer during an HTML drag, accounting for pan and zoom. */
    function squareUnderPointer(e: ReactDragEvent<HTMLDivElement>): Square | null {
        const stage = stageRef.current;
        if (!stage) return null;
        stage.setPointersPositions(e.nativeEvent);
        const point = stage.getRelativePointerPosition(); // board pixels
        return point ? squareAt(board, point.x / CELL_SIZE, point.y / CELL_SIZE) : null;
    }

    // Monsters dragged in from the panel (HTML drag and drop, not Konva).
    function handleDragOver(e: ReactDragEvent<HTMLDivElement>) {
        if (!e.dataTransfer.types.includes(MONSTER_DRAG_TYPE)) return;
        e.preventDefault(); // allows the drop
        showTarget(squareUnderPointer(e));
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
        const square = squareUnderPointer(e);
        if (square) onPlaceMonster(monsterIndex, square.col + 0.5, square.row + 0.5);
    }

    // Measured at the time, so it's right whatever the layout is doing.
    function isOverTrash(evt: Event): boolean {
        const point = clientPoint(evt);
        const rect = trashRef.current?.getBoundingClientRect();
        return !!point && !!rect
            && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
    }

    function handleTokenDragMove(square: Square, evt: Event) {
        setOverTrash(isOverTrash(evt));
        showTarget(square);
    }

    // Dropped with the pointer over the drop zone: remove it. Otherwise it moves to `square`.
    function handleTokenDragEnd(id: string, square: Square, evt: Event) {
        const remove = isOverTrash(evt);
        setDraggingToken(false);
        setOverTrash(false);
        showTarget(null);
        if (remove) {
            onRemoveToken(id);
        } else {
            onMoveToken(id, square.col + 0.5, square.row + 0.5);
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
                    {targetSquare && !overTrash && (
                        <Rect
                            x={targetSquare.col * CELL_SIZE}
                            y={targetSquare.row * CELL_SIZE}
                            width={CELL_SIZE}
                            height={CELL_SIZE}
                            fill={alpha(theme.palette.primary.main, 0.16)}
                            stroke={alpha(theme.palette.primary.main, 0.7)}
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
