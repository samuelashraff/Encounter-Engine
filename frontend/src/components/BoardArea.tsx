import { useEffect, useRef, useState } from 'react';
import CombatGrid from './CombatGrid';
import '../styles/BoardArea.css';
import SessionInfoPanel from './SessionInfoPanel';
import MonsterToolbox from './MonsterToolbox';
import type { Token } from '../types/events';
import TrashcanBox from './TrashcanBox';

interface BoardAreaProps {
    tokens: Token[];
    onAddToken: (monsterIndex: string, x: number, y: number) => void;
    onMoveToken: (id: string, x: number, y: number) => void;
    onRemoveToken: (id: string) => void;
    sessionId?: string;
    sessionTitle: string;
    numPlayers?: number;
}

export default function BoardArea({ tokens, onAddToken, onMoveToken, onRemoveToken, sessionId, sessionTitle, numPlayers }: BoardAreaProps) {

    const trashRef = useRef<HTMLDivElement>(null);
    const [trashBounds, setTrashBounds] = useState<{ x: number; y: number; width: number; height: number }>();

    useEffect(() => {
        if (!trashRef.current) return;

        const rect = trashRef.current.getBoundingClientRect();
        setTrashBounds({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });

        // Update bounds on resize
        const handleResize = () => {
            const rect = trashRef.current?.getBoundingClientRect();
            if (rect) setTrashBounds({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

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
                <CombatGrid
                    tokens={tokens}
                    onPlaceMonster={onAddToken}
                    onMoveToken={onMoveToken}
                    onRemoveToken={onRemoveToken}
                    trashBounds={trashBounds}
                />
            </div>
        </div>
    );
}
