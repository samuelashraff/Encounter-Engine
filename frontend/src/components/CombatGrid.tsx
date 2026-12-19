import { useEffect, useRef } from 'react';
import type Konva from 'konva';
import '../styles/CombatGrid.css';
import type { Monster as MonsterType } from '../types/monster';
import type { Token } from '../types/events';
import { Stage, Layer, Image, Group, Circle, Text } from 'react-konva';
import useImage from 'use-image';
import { MONSTER_DRAG_TYPE, monsterImageUrl, monsterInitials } from '../utils/monster';

const TOKEN_SIZE = 64;

interface CombatGridProps {
    tokens: Token[];
    onPlaceMonster: (monsterIndex: string, nx: number, ny: number) => void;
    onMoveToken: (id: string, nx: number, ny: number) => void;
    onRemoveToken: (id: string) => void;
    trashBounds?: { x: number; y: number; width: number; height: number };
}

interface MonsterTokenProps {
    id: string;
    monster: MonsterType;
    x: number;
    y: number;
    onDragEnd: (id: string, px: number, py: number) => void;
}

/** A monster on the board: its image, or an initials disc if it has none or the image fails. */
function MonsterToken({ id, monster, x, y, onDragEnd }: MonsterTokenProps) {
    const src = monsterImageUrl(monster);
    const [image, status] = useImage(src ?? '');
    const showImage = src && status !== 'failed';

    return (
        <Group
            x={x}
            y={y}
            draggable
            onDragEnd={(e) => {
                const pos = e.target.position(); // { x, y } in stage pixels; the parent normalises
                onDragEnd(id, pos.x, pos.y);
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
                        fill="#3a1414"
                        stroke="#bb1e1e"
                        strokeWidth={3}
                    />
                    <Text
                        text={monsterInitials(monster.name)}
                        width={TOKEN_SIZE}
                        height={TOKEN_SIZE}
                        align="center"
                        verticalAlign="middle"
                        fontSize={22}
                        fontStyle="bold"
                        fill="#fff"
                    />
                </>
            )}
        </Group>
    );
}

export default function CombatGrid({ tokens, onPlaceMonster, onMoveToken, onRemoveToken, trashBounds }: CombatGridProps) {

    const stageRef = useRef<Konva.Stage>(null);

    useEffect(() => {
        const container = stageRef.current?.container();
        if (!container) return;

        function handleDragOver(e: DragEvent) {
            e.preventDefault(); // allows drop
        }

        function handleDrop(e: DragEvent) {
            e.preventDefault();
            const monsterIndex = e.dataTransfer?.getData(MONSTER_DRAG_TYPE);
            if (!monsterIndex) return; // not a monster from the toolbox

            const stage = stageRef.current;
            if (!stage) return;
            stage.setPointersPositions(e);
            const pointerPosition = stage.getPointerPosition();
            if (!pointerPosition) return;

            // normalize x/y to 0..1 range
            const nx = pointerPosition.x / stage.width();
            const ny = pointerPosition.y / stage.height();

            onPlaceMonster(monsterIndex, nx, ny);
        }

        container.addEventListener('dragover', handleDragOver);
        container.addEventListener('drop', handleDrop);

        // Remove listeners to not accumulate multiple listeners over time
        return () => {
            container.removeEventListener('dragover', handleDragOver);
            container.removeEventListener('drop', handleDrop);
        };
    }, [onPlaceMonster]);

    function handleDragEnd(id: string, px: number, py: number): void {
        // convert px/py to normalized using stage dimensions
        const stage = stageRef.current;
        if (!stage) return;
        const nx = px / stage.width();
        const ny = py / stage.height();

        // 🗑️ Dropped on the trashcan: remove it. Otherwise it's a move. Exactly one event either way.

        // Get absolute position in viewport
        const stageBox = stage.container().getBoundingClientRect();
        const absX = px + stageBox.left;
        const absY = py + stageBox.top;
        if (
            trashBounds &&
            absX >= trashBounds.x &&
            absX <= trashBounds.x + trashBounds.width &&
            absY >= trashBounds.y &&
            absY <= trashBounds.y + trashBounds.height
        ) {
            onRemoveToken(id);
        } else {
            onMoveToken(id, nx, ny);
        }
    }

    return (
        <div className="combatgrid-root">
            <Stage ref={stageRef} width={window.innerWidth} height={window.innerHeight}>
                <Layer>
                    {tokens.map((token) => (
                        <MonsterToken
                            key={token.id}
                            id={token.id}
                            monster={token.monster}
                            x={token.x * window.innerWidth}
                            y={token.y * window.innerHeight}
                            onDragEnd={handleDragEnd}
                        />
                    ))}
                </Layer>
            </Stage>
        </div>
    );
}