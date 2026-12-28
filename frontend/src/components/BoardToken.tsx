import { useMemo } from 'react';
import Konva from 'konva';
import { alpha } from '@mui/material/styles';
import { Image, Group, Circle, Text, Label, Tag, Rect, Line, Path } from 'react-konva';
import useImage from 'use-image';
import type { BoardSize, Token } from '../types/events';
import type { Monster } from '../types/monster';
import { theme } from '../theme';
import { monsterImageUrl, monsterInitials } from '../utils/monster';
import { healthOf } from '../utils/hp';
import {
    BENCH, CELL_SIZE, type Footprint, clamp, landingAt, toPixels, tokenPixels, tokenSquares,
} from '../utils/boardGeometry';

const FONT_FAMILY = theme.typography.fontFamily;

/** Laid over a token at 0 HP: darkened, with a red cross. `round` for initials discs. */
function DownOverlay({ size, round }: { size: number; round: boolean }) {
    const inset = size * 0.3;
    const cross = { stroke: theme.palette.error.light, strokeWidth: 4, lineCap: 'round' as const, listening: false };
    return (
        <>
            {round
                ? <Circle x={size / 2} y={size / 2} radius={size / 2 - 2} fill="rgba(18, 18, 21, 0.6)" listening={false} />
                : <Rect width={size} height={size} cornerRadius={4} fill="rgba(18, 18, 21, 0.6)" listening={false} />}
            <Line points={[inset, inset, size - inset, size - inset]} {...cross} />
            <Line points={[size - inset, inset, inset, size - inset]} {...cross} />
        </>
    );
}

// A droplet, in a 24 x 24 box (as in Material's water drop icon).
const DROPLET = 'M12 2c-5.33 4.55-8 8.48-8 11.8 0 4.98 3.8 8.2 8 8.2s8-3.22 8-8.2c0-3.32-2.67-7.25-8-11.8z';

/** At the top-right of a bloodied token (at or below half HP): a red badge with a droplet. */
function BloodiedBadge({ size }: { size: number }) {
    return (
        <Group x={size - 6} y={6} listening={false}>
            <Circle radius={10} fill={theme.palette.error.main} stroke={theme.palette.background.default} strokeWidth={2} />
            <Path data={DROPLET} fill="#fff" scaleX={0.5} scaleY={0.5} x={-6} y={-6} />
        </Group>
    );
}

/** At the top-left of a monster with others of its kind: its number ("Goblin 2"). */
function NumberBadge({ number }: { number: number }) {
    return (
        <Group x={6} y={6} listening={false}>
            <Circle radius={10} fill={theme.palette.background.default} stroke={theme.palette.text.secondary} strokeWidth={2} />
            <Text
                text={String(number)}
                width={20}
                height={20}
                offsetX={10}
                offsetY={10}
                align="center"
                verticalAlign="middle"
                fontSize={11}
                fontStyle="bold"
                fontFamily={FONT_FAMILY}
                fill={theme.palette.text.primary}
            />
        </Group>
    );
}

/** A disc with initials: player tokens, and monsters without a usable image. */
function InitialsDisc({ text, size, ring, down }: { text: string; size: number; ring: string; down: boolean }) {
    return (
        <>
            <Circle
                x={size / 2}
                y={size / 2}
                radius={size / 2 - 2}
                fill={theme.palette.board.token}
                stroke={ring}
                strokeWidth={3}
            />
            <Text
                text={text}
                width={size}
                height={size}
                align="center"
                verticalAlign="middle"
                fontSize={Math.round(size * 0.36)}
                fontStyle="bold"
                fontFamily={FONT_FAMILY}
                fill={theme.palette.text.primary}
            />
            {down && <DownOverlay size={size} round />}
        </>
    );
}

/** A monster: its image, or an initials disc (red ring) if it has none or the image fails. */
function MonsterFace({ monster, size, down }: { monster: Monster; size: number; down: boolean }) {
    const src = monsterImageUrl(monster);
    const [image, status] = useImage(src ?? '');
    if (src && status !== 'failed') {
        return (
            <>
                <Image image={image} width={size} height={size} />
                {down && <DownOverlay size={size} round={false} />}
            </>
        );
    }
    return <InitialsDisc text={monsterInitials(monster.name)} size={size} ring={theme.palette.error.light} down={down} />;
}

const NAME_STYLE = { fontSize: 13, fontStyle: 'bold', fontFamily: FONT_FAMILY, padding: 4 } as const;
const NAME_MAX_WIDTH = 2 * CELL_SIZE;

/**
 * The character's name, centred under the token on a dark label so it reads over anything,
 * including a monster in the square below (tokens are drawn so names end up on top; see
 * CombatGrid). Long names are cut off with "…".
 */
function NameLabel({ name, size }: { name: string; size: number }) {
    // Measure the name so the label hugs it.
    const width = useMemo(() => Math.min(NAME_MAX_WIDTH, new Konva.Text({ text: name, ...NAME_STYLE }).width()), [name]);
    return (
        <Label x={size / 2} y={size + 2} offsetX={width / 2} listening={false}>
            <Tag fill={alpha(theme.palette.background.default, 0.85)} cornerRadius={4} />
            <Text
                text={name}
                width={width}
                align="center"
                wrap="none"
                ellipsis
                fill={theme.palette.text.primary}
                {...NAME_STYLE}
            />
        </Label>
    );
}

/** A player's character: initials disc with a blue ring and the name underneath. */
function PlayerFace({ name, size, down }: { name: string; size: number; down: boolean }) {
    return (
        <>
            <InitialsDisc text={monsterInitials(name)} size={size} ring={theme.palette.board.player} down={down} />
            <NameLabel name={name} size={size} />
        </>
    );
}

interface BoardTokenProps {
    token: Token;
    board: BoardSize;
    /** Drawn faded, e.g. because its player isn't connected right now. */
    dimmed?: boolean;
    /** A monster's number, when there are others of its kind (see utils/combat.shownNumber). */
    badge?: number | null;
    /** Whether you may move it; if not, dragging it pans the board instead. */
    draggable?: boolean;
    /** Clicked (not dragged): open its popup. */
    onSelect: (token: Token) => void;
    onDragStart: () => void;
    /** Where the token would land if dropped now. */
    onDragMove: (token: Token, footprint: Footprint, evt: Event) => void;
    /** Dropped: `node` is the dragged token, for settling it in place or sending it back. */
    onDragEnd: (token: Token, footprint: Footprint, node: Konva.Node, evt: Event) => void;
}

/** A token on the board or in the starting area. Drag it to move it; it snaps when dropped. */
export default function BoardToken({
    token, board, dimmed = false, badge = null, draggable = true, onSelect, onDragStart, onDragMove, onDragEnd,
}: BoardTokenProps) {
    const squares = tokenSquares(token);
    const size = tokenPixels(token);
    // Markers use what this viewer knows: players never see a monster as bloodied (see utils/hp).
    const health = healthOf(token.hp);
    const down = health === 'down';
    const position = toPixels(token.zone, token.x, token.y);
    const landingOf = (node: Konva.Node) => landingAt(board, node.x(), node.y(), squares);

    return (
        <Group
            // The group's position is the token's centre, in board pixels.
            x={position.x}
            y={position.y}
            offsetX={size / 2}
            offsetY={size / 2}
            opacity={dimmed ? 0.45 : 1}
            draggable={draggable}
            // A click that wobbles a few pixels is still a click, not a drag.
            dragDistance={4}
            onClick={() => onSelect(token)}
            onTap={() => onSelect(token)}
            onMouseEnter={(e) => {
                const container = e.target.getStage()?.container();
                if (container) container.style.cursor = draggable ? 'grab' : 'pointer';
            }}
            onMouseLeave={(e) => {
                const container = e.target.getStage()?.container();
                if (container) container.style.cursor = '';
            }}
            onDragStart={onDragStart}
            onDragMove={(e) => {
                // Follow the pointer freely within the board and the starting area above it;
                // where it lands is decided when it's dropped.
                const node = e.target;
                const half = (squares / 2) * CELL_SIZE;
                node.x(clamp(node.x(), half, Math.max(board.cols * CELL_SIZE, BENCH.width) - half));
                node.y(clamp(node.y(), BENCH.top + half, board.rows * CELL_SIZE - half));
                onDragMove(token, landingOf(node), e.evt);
            }}
            onDragEnd={(e) => onDragEnd(token, landingOf(e.target), e.target, e.evt)}
        >
            {token.kind === 'monster'
                ? <MonsterFace monster={token.monster} size={size} down={down} />
                : <PlayerFace name={token.name} size={size} down={down} />}
            {health === 'bloodied' && <BloodiedBadge size={size} />}
            {badge !== null && <NumberBadge number={badge} />}
        </Group>
    );
}
