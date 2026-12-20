import { useRef } from 'react';
import CombatGrid from './CombatGrid';
import '../styles/BoardArea.css';
import SessionInfoPanel from './SessionInfoPanel';
import MonsterToolbox from './MonsterToolbox';
import type { BoardSize, Token } from '../types/events';
import TrashcanBox from './TrashcanBox';

interface BoardAreaProps {
    board: BoardSize | null;
    tokens: Token[];
    onAddToken: (monsterIndex: string, x: number, y: number) => void;
    onMoveToken: (id: string, x: number, y: number) => void;
    onRemoveToken: (id: string) => void;
    sessionId?: string;
    sessionTitle: string;
    numPlayers?: number;
}

export default function BoardArea({ board, tokens, onAddToken, onMoveToken, onRemoveToken, sessionId, sessionTitle, numPlayers }: BoardAreaProps) {

    const trashRef = useRef<HTMLDivElement>(null);

    // Measured at drop time, so it's right even if the layout shifted since the page loaded.
    function isOverTrash(clientX: number, clientY: number): boolean {
        const rect = trashRef.current?.getBoundingClientRect();
        return !!rect && clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom;
    }

    return (
        <div className="boardarea-root">
            <div className="sessioninfo-top">
                <SessionInfoPanel
                    sessionId={sessionId}
                    sessionTitle={sessionTitle}
                    numPlayers={numPlayers}
                />
                <TrashcanBox ref={trashRef}/>
            </div>
            <MonsterToolbox />
            <div className="canvas-area">
                {board && (
                    <CombatGrid
                        board={board}
                        tokens={tokens}
                        onPlaceMonster={onAddToken}
                        onMoveToken={onMoveToken}
                        onRemoveToken={onRemoveToken}
                        isOverTrash={isOverTrash}
                    />
                )}
            </div>
        </div>
    );
}
