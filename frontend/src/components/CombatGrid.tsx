import { useEffect, useRef, type DragEvent as ReactDragEvent } from 'react';
import type Konva from 'konva';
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
    /** Whether a point in the browser window is over the trashcan, checked at drop time. */
    isOverTrash: (clientX: number, clientY: number) => boolean;
}

interface MonsterTokenProps {
    token: Token;
    board: BoardSize;
    onDragEnd: (id: string, x: number, y: number, evt: Event) => void;
}

/** A monster on the board: its image, or an initials disc if it has none or the image fails. */
function MonsterToken({ token, board, onDragEnd }: MonsterTokenProps) {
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
            onDragMove={(e) => {
                // Keep the token on the board while dragging.
                const node = e.target;
                node.x(clamp(node.x(), 0, board.cols * CELL_SIZE));
                node.y(clamp(node.y(), 0, board.rows * CELL_SIZE));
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
 * player has their own camera: drag empty space to pan, use the mouse wheel to zoom.
 */
export default function CombatGrid({ board, tokens, onPlaceMonster, onMoveToken, onRemoveToken, isOverTrash }: CombatGridProps) {
    const containerRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<Konva.Stage>(null);
    const { width, height } = useElementSize(containerRef);
    const boardWidth = board.cols * CELL_SIZE;
    const boardHeight = board.rows * CELL_SIZE;

    // Start with the whole board in view (between 50% and 100% zoom), centred. The camera is
    // then managed by Konva directly (dragging / wheel), so React never resets it.
    const framedBoard = useRef<string | null>(null);
    useEffect(() => {
        const stage = stageRef.current;
        const boardKey = `${board.cols}x${board.rows}`;
        if (!stage || width === 0 || height === 0 || framedBoard.current === boardKey) return;
        framedBoard.current = boardKey;
        const zoom = clamp(Math.min(width / boardWidth, height / boardHeight), 0.5, 1);
        stage.scale({ x: zoom, y: zoom });
        stage.position({ x: (width - boardWidth * zoom) / 2, y: (height - boardHeight * zoom) / 2 });
    }, [width, height, board.cols, board.rows, boardWidth, boardHeight]);

    // Zoom around the pointer. exp() keeps it smooth for both mouse wheels and trackpads.
    function handleWheel(e: Konva.KonvaEventObject<WheelEvent>) {
        e.evt.preventDefault();
        const stage = stageRef.current;
        const pointer = stage?.getPointerPosition();
        if (!stage || !pointer) return;
        const oldZoom = stage.scaleX();
        const zoom = clamp(oldZoom * Math.exp(-e.evt.deltaY * 0.0015), MIN_ZOOM, MAX_ZOOM);
        const pointOnBoard = { x: (pointer.x - stage.x()) / oldZoom, y: (pointer.y - stage.y()) / oldZoom };
        stage.scale({ x: zoom, y: zoom });
        stage.position({ x: pointer.x - pointOnBoard.x * zoom, y: pointer.y - pointOnBoard.y * zoom });
    }

    // Monsters dragged in from the toolbox (HTML drag and drop, not Konva).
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

    // 🗑️ Dropped with the pointer over the trashcan: remove it. Otherwise it's a move.
    function handleTokenDragEnd(id: string, x: number, y: number, evt: Event) {
        const pointer = clientPoint(evt);
        if (pointer && isOverTrash(pointer.x, pointer.y)) {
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
                            onDragEnd={handleTokenDragEnd}
                        />
                    ))}
                </Layer>
            </Stage>
        </div>
    );
}
