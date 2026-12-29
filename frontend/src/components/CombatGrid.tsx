import { useCallback, useEffect, useImperativeHandle, useRef, useState, type DragEvent as ReactDragEvent, type Ref } from 'react';
import Konva from 'konva';
import { IconButton, Tooltip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import FitScreenRounded from '@mui/icons-material/FitScreenRounded';
import RemoveRounded from '@mui/icons-material/RemoveRounded';
import '../styles/CombatGrid.css';
import type { BoardSize, Member, Token, Zone } from '../types/events';
import { Stage, Layer, Rect, Shape, Text, Circle, Group } from 'react-konva';
import useImage from 'use-image';
import BoardToken from './BoardToken';
import { useElementSize } from '../hooks/useElementSize';
import { useSnackbar } from '../context/useSnackbar';
import { theme } from '../theme';
import { MONSTER_DRAG_TYPE, draggedMonsterSquares, monsterImageUrl } from '../utils/monster';
import { canAddMonsters, canMove, canRemove } from '../utils/permissions';
import { ERROR_MESSAGES } from '../utils/errors';
import {
    BENCH, BENCH_LABEL_HEIGHT, CELL_SIZE, type Footprint, blockedReason, centreOf, clamp, landingAt,
    toPixels, tokenPixels,
} from '../utils/boardGeometry';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;
const ZOOM_STEP = 1.25; // per click of the zoom buttons

/** Where the pointer was in the browser window when an event happened (mouse, pen or touch). */
function clientPoint(evt: Event): { x: number; y: number } | null {
    if (evt instanceof MouseEvent) return { x: evt.clientX, y: evt.clientY }; // includes PointerEvent
    if (typeof TouchEvent !== 'undefined' && evt instanceof TouchEvent && evt.changedTouches.length > 0) {
        return { x: evt.changedTouches[0].clientX, y: evt.changedTouches[0].clientY };
    }
    return null;
}

/** What the rest of the page can ask the board to do. */
export interface CombatGridHandle {
    /** Pan to a token and briefly ring it, so people can find it (e.g. "where's my character?"). */
    focusToken: (id: string) => void;
}

interface CombatGridProps {
    board: BoardSize;
    tokens: Token[];
    /** This browser's role: decides which tokens it can drag, and whether it can remove them. */
    you: Member | null;
    /** Member ids of players who aren't connected: their tokens are drawn faded. */
    offlineOwners: Set<string>;
    /** Whose turn it is in combat: that token gets a glowing gold border. */
    activeTokenId?: string | null;
    /** Monsters' numbers worth showing (token id -> number), drawn as a badge. */
    numbers?: Map<string, number>;
    onPlaceMonster: (monsterIndex: string, x: number, y: number) => void;
    onMoveToken: (id: string, x: number, y: number, zone: Zone) => void;
    onRemoveToken: (id: string) => void;
    /** A token was clicked: show its popup at `anchor` (window coordinates, beside the token). */
    onSelectToken: (id: string, anchor: { top: number; left: number }) => void;
    /** The view moved (pan, zoom, a drag starting): anything placed beside a token is now off. */
    onCameraMove: () => void;
    ref?: Ref<CombatGridHandle>;
}

const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A ring that pulses out around a token once, to show where it is; then it's done. */
function FindRing({ x, y, radius, onDone }: { x: number; y: number; radius: number; onDone: () => void }) {
    const ringRef = useRef<Konva.Circle>(null);
    useEffect(() => {
        const ring = ringRef.current;
        if (!ring) return;
        if (prefersReducedMotion()) {
            const timer = setTimeout(onDone, 1500); // just show it for a moment
            return () => clearTimeout(timer);
        }
        const tween = new Konva.Tween({
            node: ring, duration: 1.2, scaleX: 1.6, scaleY: 1.6, opacity: 0,
            easing: Konva.Easings.EaseOut, onFinish: onDone,
        });
        tween.play();
        return () => tween.destroy();
    }, [onDone]);
    return (
        <Circle
            ref={ringRef}
            x={x}
            y={y}
            radius={radius}
            stroke={theme.palette.primary.main}
            strokeWidth={3}
            strokeScaleEnabled={false}
            listening={false}
        />
    );
}

/**
 * A glowing gold border on the token whose turn it is, following the token's own edge: a
 * circle on players' discs (and monsters without a picture, drawn as discs too), a square on
 * monsters' pictures. It pulses gently (still for anyone who prefers reduced motion), on a
 * layer of its own so only it is redrawn.
 */
function TurnBorder({ token }: { token: Token }) {
    const groupRef = useRef<Konva.Group>(null);
    const size = tokenPixels(token);
    const centre = toPixels(token.zone, token.x, token.y);
    // The same test BoardToken uses to draw a monster's picture rather than its initials.
    const src = token.kind === 'monster' ? monsterImageUrl(token.monster) : undefined;
    const [, status] = useImage(src ?? '');
    const square = !!src && status !== 'failed';

    useEffect(() => {
        const group = groupRef.current;
        if (!group || prefersReducedMotion()) return;
        const animation = new Konva.Animation((frame) => {
            if (frame) group.opacity(0.7 + 0.3 * Math.sin(frame.time / 450));
        }, group.getLayer());
        animation.start();
        return () => {
            animation.stop();
        };
    }, []);

    const glow = {
        stroke: theme.palette.primary.main,
        strokeWidth: 4,
        shadowColor: theme.palette.primary.main,
        shadowBlur: 14,
        shadowOpacity: 0.9,
    };
    return (
        <Group ref={groupRef} listening={false}>
            {square ? (
                // Monsters' pictures fill the token's square (see BoardToken).
                <Rect x={centre.x - size / 2} y={centre.y - size / 2} width={size} height={size} cornerRadius={4} {...glow} />
            ) : (
                // Over the disc's own ring (BoardToken's InitialsDisc).
                <Circle x={centre.x} y={centre.y} radius={size / 2 - 2} {...glow} />
            )}
        </Group>
    );
}

/** The highlighted landing spot while dragging; `blocked` when the token can't go there. */
interface Target extends Footprint {
    blocked: boolean;
}

/**
 * The shared board, with the starting area (where new player tokens wait) above it. Everyone
 * sees the same board, but each player has their own camera: drag empty space to pan, use the
 * mouse wheel or the zoom buttons to zoom. Tokens cover as many squares as their creature's
 * size, snap to whole squares and can't share squares. While one is being dragged (or a
 * monster dragged in from the panel) the squares it would land on are highlighted, gold if it
 * can go there and red if not, and a drop zone for removing tokens appears.
 */
export default function CombatGrid({
    board, tokens, you, offlineOwners, activeTokenId = null, numbers, onPlaceMonster, onMoveToken, onRemoveToken,
    onSelectToken, onCameraMove, ref,
}: CombatGridProps) {
    const showSnackbar = useSnackbar();
    const containerRef = useRef<HTMLDivElement>(null);
    const stageRef = useRef<Konva.Stage>(null);
    const trashRef = useRef<HTMLDivElement>(null);
    const { width, height } = useElementSize(containerRef);
    const boardWidth = board.cols * CELL_SIZE;
    const boardHeight = board.rows * CELL_SIZE;

    // Everything drawn: the starting area (with its label) above the board.
    const content = {
        top: BENCH.top - BENCH_LABEL_HEIGHT,
        width: Math.max(boardWidth, BENCH.width),
        height: boardHeight - (BENCH.top - BENCH_LABEL_HEIGHT),
    };

    // The camera is managed by Konva directly (dragging / zooming), so React never resets it;
    // `zoom` only mirrors the scale for the zoom readout.
    const [zoom, setZoom] = useState(1);
    // The remove drop zone: shown while dragging a token, if you're allowed to remove it.
    const [showTrash, setShowTrash] = useState(false);
    const [overTrash, setOverTrash] = useState(false);
    const [target, setTarget] = useState<Target | null>(null);
    // The token being pointed out by focusToken; `key` restarts the ring if asked again.
    const [found, setFound] = useState<{ id: string; key: number } | null>(null);
    // Stable, so the ring's animation isn't restarted every time the board re-renders.
    const clearFound = useCallback(() => setFound(null), []);

    useImperativeHandle(ref, () => ({
        focusToken(id: string) {
            const stage = stageRef.current;
            const token = tokens.find((t) => t.id === id);
            if (!stage || !token) return;
            onCameraMove();
            const centre = toPixels(token.zone, token.x, token.y);
            const zoom = stage.scaleX();
            const position = { x: width / 2 - centre.x * zoom, y: height / 2 - centre.y * zoom };
            if (prefersReducedMotion()) {
                stage.position(position);
            } else {
                stage.to({ ...position, duration: 0.35, easing: Konva.Easings.EaseInOut });
            }
            setFound({ id, key: Date.now() });
        },
    }), [tokens, width, height, onCameraMove]);

    /** Highlight where a dragged token (or monster from the panel) would land. */
    function showTarget(footprint: Footprint | null, kind: Token['kind'] = 'monster', ignoreId?: string) {
        const next = footprint && { ...footprint, blocked: blockedReason(footprint, kind, tokens, ignoreId) !== null };
        // Drag events fire constantly; only re-render when the highlight actually changes.
        setTarget((prev) =>
            prev && next && prev.zone === next.zone && prev.col === next.col && prev.row === next.row
                && prev.squares === next.squares && prev.blocked === next.blocked ? prev : next);
    }

    /** Zoom to `level`, keeping the board point under `focus` (stage pixels) where it is. */
    function zoomTo(level: number, focus: { x: number; y: number }) {
        const stage = stageRef.current;
        if (!stage) return;
        onCameraMove();
        const oldZoom = stage.scaleX();
        const newZoom = clamp(level, MIN_ZOOM, MAX_ZOOM);
        const pointOnBoard = { x: (focus.x - stage.x()) / oldZoom, y: (focus.y - stage.y()) / oldZoom };
        stage.scale({ x: newZoom, y: newZoom });
        stage.position({ x: focus.x - pointOnBoard.x * newZoom, y: focus.y - pointOnBoard.y * newZoom });
        setZoom(newZoom);
    }

    /** Show the board and the starting area, centred, at a zoom between `min` and `max`. */
    function frameBoard(min: number, max: number) {
        const stage = stageRef.current;
        if (!stage || width === 0 || height === 0) return;
        const newZoom = clamp(Math.min(width / content.width, height / content.height) * 0.95, min, max);
        stage.scale({ x: newZoom, y: newZoom });
        stage.position({
            x: (width - content.width * newZoom) / 2,
            y: (height - content.height * newZoom) / 2 - content.top * newZoom,
        });
        setZoom(newZoom);
    }

    // Start with everything in view (between 50% and 100% zoom), once per board size.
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
        return point ? landingAt(board, point.x, point.y, draggedMonsterSquares(e.dataTransfer)) : null;
    }

    // Monsters dragged in from the panel (HTML drag and drop, not Konva).
    function handleDragOver(e: ReactDragEvent<HTMLDivElement>) {
        if (!e.dataTransfer.types.includes(MONSTER_DRAG_TYPE) || !canAddMonsters(you)) return;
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
        if (!monsterIndex || !canAddMonsters(you)) return;
        e.preventDefault();
        const footprint = landingUnderPointer(e);
        if (!footprint) return;
        const reason = blockedReason(footprint, 'monster', tokens);
        if (reason) {
            showSnackbar(ERROR_MESSAGES[reason], 'error');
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

    // Clicked: tell the page where the token's top-right corner is on screen, for its popup.
    function handleSelect(token: Token) {
        const stage = stageRef.current;
        const container = containerRef.current?.getBoundingClientRect();
        if (!stage || !container) return;
        const centre = toPixels(token.zone, token.x, token.y);
        const half = tokenPixels(token) / 2;
        const corner = stage.getAbsoluteTransform().point({ x: centre.x + half, y: centre.y - half });
        onSelectToken(token.id, { top: container.top + corner.y, left: container.left + corner.x + 8 });
    }

    function handleTokenDragMove(token: Token, footprint: Footprint, evt: Event) {
        setOverTrash(isOverTrash(evt));
        showTarget(footprint, token.kind, token.id);
    }

    // Dropped over the drop zone: remove it. Somewhere it may go: move there. Otherwise it goes back.
    function handleTokenDragEnd(token: Token, footprint: Footprint, node: Konva.Node, evt: Event) {
        const remove = isOverTrash(evt);
        setShowTrash(false);
        setOverTrash(false);
        showTarget(null);
        if (remove) {
            onRemoveToken(token.id);
        } else if (blockedReason(footprint, token.kind, tokens, token.id) === null) {
            // Settle in place right away. If it lands where it started, its position props
            // don't change, so React wouldn't move it back there.
            const { x, y } = centreOf(footprint);
            node.position(toPixels(footprint.zone, x, y));
            onMoveToken(token.id, x, y, footprint.zone);
        } else {
            // Slide back to where it was; its props never changed, so React won't do it.
            node.to({ ...toPixels(token.zone, token.x, token.y), duration: 0.15 });
        }
    }

    // Monsters first, then player tokens from the bottom of the board up: each player's name
    // hangs below their square, so this keeps it on top of whatever is in the square below.
    const drawOrder = [...tokens].sort((a, b) =>
        (a.kind === 'player' ? 1 : 0) - (b.kind === 'player' ? 1 : 0) || b.y - a.y);

    const foundToken = found && tokens.find((t) => t.id === found.id);
    const foundCentre = foundToken && toPixels(foundToken.zone, foundToken.x, foundToken.y);
    const activeToken = activeTokenId ? tokens.find((t) => t.id === activeTokenId) : undefined;

    const targetCorner = target && toPixels(target.zone, target.col, target.row);
    const targetColour = target?.blocked ? theme.palette.error.light : theme.palette.primary.main;

    return (
        <div
            ref={containerRef}
            className="combatgrid-root"
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
        >
            <Stage
                ref={stageRef}
                width={width}
                height={height}
                draggable
                onWheel={handleWheel}
                onDragStart={onCameraMove} // panning, or a token drag bubbling up
            >
                {/* The board, its grid and the starting area never change during a drag, so they
                    get their own layer. */}
                <Layer listening={false}>
                    <Text
                        x={BENCH.left}
                        y={BENCH.top - BENCH_LABEL_HEIGHT}
                        text="Starting area"
                        fontSize={14}
                        fontStyle="bold"
                        fontFamily={theme.typography.fontFamily}
                        fill={theme.palette.text.secondary}
                    />
                    <Rect
                        // The starting area: one row of slots, deliberately without grid lines.
                        x={BENCH.left}
                        y={BENCH.top}
                        width={BENCH.width}
                        height={BENCH.height}
                        fill={theme.palette.board.main}
                        stroke={theme.palette.board.edge}
                        strokeWidth={2}
                        cornerRadius={8}
                    />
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
                    {target && targetCorner && !overTrash && (
                        <Rect
                            x={targetCorner.x}
                            y={targetCorner.y}
                            width={target.squares * CELL_SIZE}
                            height={target.squares * CELL_SIZE}
                            fill={alpha(targetColour, 0.16)}
                            stroke={alpha(targetColour, 0.7)}
                            strokeWidth={2}
                            strokeScaleEnabled={false}
                            cornerRadius={4}
                            listening={false}
                        />
                    )}
                    {drawOrder.map((token) => (
                        <BoardToken
                            key={token.id}
                            token={token}
                            board={board}
                            dimmed={token.kind === 'player' && offlineOwners.has(token.owner)}
                            badge={numbers?.get(token.id) ?? null}
                            // Tokens you can't move don't pick up: dragging them pans the board.
                            draggable={canMove(you, token)}
                            onSelect={handleSelect}
                            onDragStart={() => setShowTrash(canRemove(you))}
                            onDragMove={handleTokenDragMove}
                            onDragEnd={handleTokenDragEnd}
                        />
                    ))}
                    {found && foundToken && foundCentre && (
                        <FindRing
                            key={found.key}
                            x={foundCentre.x}
                            y={foundCentre.y}
                            radius={tokenPixels(foundToken) / 2 + 6}
                            onDone={clearFound}
                        />
                    )}
                </Layer>
                {activeToken && (
                    <Layer listening={false}>
                        <TurnBorder key={activeToken.id} token={activeToken} />
                    </Layer>
                )}
            </Stage>

            {showTrash && (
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
                    <IconButton
                        aria-label="Fit board to screen"
                        onClick={() => {
                            onCameraMove();
                            frameBoard(MIN_ZOOM, MAX_ZOOM);
                        }}
                    >
                        <FitScreenRounded fontSize="small" />
                    </IconButton>
                </Tooltip>
            </div>
        </div>
    );
}
