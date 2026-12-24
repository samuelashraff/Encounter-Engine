import { useEffect, useRef, useState, type DragEvent as ReactDragEvent } from 'react';
import type Konva from 'konva';
import { IconButton, Tooltip } from '@mui/material';
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import FitScreenRounded from '@mui/icons-material/FitScreenRounded';
import RemoveRounded from '@mui/icons-material/RemoveRounded';
import '../styles/CombatGrid.css';
import type { BoardSize, Token } from '../types/events';
import { Stage, Layer, Image, Group, Circle, Text, Rect } from 'react-konva';
import useImage from 'use-image';
import { useElementSize } from '../hooks/useElementSize';
import { theme } from '../theme';
import { MONSTER_DRAG_TYPE, monsterImageUrl, monsterInitials } from '../utils/monster';

// Positions are in grid squares; this is how big a square is at 100% zoom. Tokens are one square.
const CELL_SIZE = 64;
const TOKEN_SIZE = CELL_SIZE;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 1.25; // per click of the zoom buttons

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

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
    onDragMove: (evt: Event) => void;
    onDragEnd: (id: string, x: number, y: number, evt: Event) => void;
}

/** A monster on the board: its image, or an initials disc if it has none or the image fails. */
function MonsterToken({ token, board, onDragStart, onDragMove, onDragEnd }: MonsterTokenProps) {
    const src = monsterImageUrl(token.monster);
    const [image, status] = useImage(src ?? '');
    const showImage = src && status !== 'failed';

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
                // Keep the token on the board while dragging.
                const node = e.target;
                node.x(clamp(node.x(), 0, board.cols * CELL_SIZE));
                node.y(clamp(node.y(), 0, board.rows * CELL_SIZE));
                onDragMove(e.evt);
            }}
            onDragEnd={(e) => {
                onDragEnd(token.id, e.target.x() / CELL_SIZE, e.target.y() / CELL_SIZE, e.evt);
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
 * buttons to zoom. Dragging a token shows a drop zone for removing it.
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

    // Monsters dragged in from the panel (HTML drag and drop, not Konva).
    function handleDragOver(e: ReactDragEvent<HTMLDivElement>) {
        if (e.dataTransfer.types.includes(MONSTER_DRAG_TYPE)) e.preventDefault(); // allows the drop
    }

    function handleDrop(e: ReactDragEvent<HTMLDivElement>) {
        const monsterIndex = e.dataTransfer.getData(MONSTER_DRAG_TYPE);
        const stage = stageRef.current;
        if (!monsterIndex || !stage) return;
        e.preventDefault();
        stage.setPointersPositions(e.nativeEvent);
        const point = stage.getRelativePointerPosition(); // board pixels, accounting for pan/zoom
        if (!point) return;
        onPlaceMonster(
            monsterIndex,
            clamp(point.x / CELL_SIZE, 0, board.cols),
            clamp(point.y / CELL_SIZE, 0, board.rows),
        );
    }

    // Measured at the time, so it's right whatever the layout is doing.
    function isOverTrash(evt: Event): boolean {
        const point = clientPoint(evt);
        const rect = trashRef.current?.getBoundingClientRect();
        return !!point && !!rect
            && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
    }

    // Dropped with the pointer over the drop zone: remove it. Otherwise it's a move.
    function handleTokenDragEnd(id: string, x: number, y: number, evt: Event) {
        const remove = isOverTrash(evt);
        setDraggingToken(false);
        setOverTrash(false);
        if (remove) {
            onRemoveToken(id);
        } else {
            onMoveToken(id, x, y);
        }
    }

    return (
        <div ref={containerRef} className="combatgrid-root" onDragOver={handleDragOver} onDrop={handleDrop}>
            <Stage ref={stageRef} width={width} height={height} draggable onWheel={handleWheel}>
                <Layer>
                    <Rect
                        width={boardWidth}
                        height={boardHeight}
                        fill={theme.palette.board.main}
                        stroke={theme.palette.board.edge}
                        strokeWidth={2}
                        listening={false}
                    />
                    {tokens.map((token) => (
                        <MonsterToken
                            key={token.id}
                            token={token}
                            board={board}
                            onDragStart={() => setDraggingToken(true)}
                            onDragMove={(evt) => setOverTrash(isOverTrash(evt))}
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
