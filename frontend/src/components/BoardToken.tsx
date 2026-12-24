import { useMemo } from 'react';
import Konva from 'konva';
import { alpha } from '@mui/material/styles';
import { Image, Group, Circle, Text, Label, Tag } from 'react-konva';
import useImage from 'use-image';
import type { BoardSize, Token } from '../types/events';
import type { Monster } from '../types/monster';
import { theme } from '../theme';
import { monsterImageUrl, monsterInitials } from '../utils/monster';
import {
    BENCH, CELL_SIZE, type Footprint, clamp, landingAt, toPixels, tokenPixels, tokenSquares,
} from '../utils/boardGeometry';

const FONT_FAMILY = theme.typography.fontFamily;

/** A disc with initials: player tokens, and monsters without a usable image. */
function InitialsDisc({ text, size, ring }: { text: string; size: number; ring: string }) {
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
        </>
    );
}

/** A monster: its image, or an initials disc (red ring) if it has none or the image fails. */
function MonsterFace({ monster, size }: { monster: Monster; size: number }) {
    const src = monsterImageUrl(monster);
    const [image, status] = useImage(src ?? '');
    if (src && status !== 'failed') return <Image image={image} width={size} height={size} />;
    return <InitialsDisc text={monsterInitials(monster.name)} size={size} ring={theme.palette.error.light} />;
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
function PlayerFace({ name, size }: { name: string; size: number }) {
    return (
        <>
            <InitialsDisc text={monsterInitials(name)} size={size} ring={theme.palette.board.player} />
            <NameLabel name={name} size={size} />
        </>
    );
}

interface BoardTokenProps {
    token: Token;
    board: BoardSize;
    /** Drawn faded, e.g. because its player isn't connected right now. */
    dimmed?: boolean;
    /** Whether you may move it; if not, dragging it pans the board instead. */
    draggable?: boolean;
    onDragStart: () => void;
    /** Where the token would land if dropped now. */
    onDragMove: (token: Token, footprint: Footprint, evt: Event) => void;
    /** Dropped: `node` is the dragged token, for settling it in place or sending it back. */
    onDragEnd: (token: Token, footprint: Footprint, node: Konva.Node, evt: Event) => void;
}

/** A token on the board or in the starting area. Drag it to move it; it snaps when dropped. */
export default function BoardToken({ token, board, dimmed = false, draggable = true, onDragStart, onDragMove, onDragEnd }: BoardTokenProps) {
    const squares = tokenSquares(token);
    const size = tokenPixels(token);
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
                ? <MonsterFace monster={token.monster} size={size} />
                : <PlayerFace name={token.name} size={size} />}
        </Group>
    );
}
