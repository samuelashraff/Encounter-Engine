import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { Token } from '../types/events';
import TokenAvatar from './TokenAvatar';
import '../styles/TurnAnnouncement.css';

interface TurnAnnouncementProps {
    token: Token;
    /** "Thorin", or "Goblin 2". */
    name: string;
    round: number;
    /** It's this player's own turn ("Your turn"), rather than a monster's (for the DM). */
    yours: boolean;
    onClose: () => void;
}

/**
 * A big card in the middle of the screen when a turn starts: "Your turn" for the player whose
 * turn it is, and for the DM, which monster's turn it is. Clicking anywhere (the card too)
 * closes it, and so do Esc, Enter and Space. Focus goes back where it was afterwards.
 */
export default function TurnAnnouncement({ token, name, round, yours, onClose }: TurnAnnouncementProps) {
    const overlayRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        overlayRef.current?.focus();
        return () => previous?.focus();
    }, []);

    function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClose();
        }
    }

    return (
        <div
            ref={overlayRef}
            className="turn-announcement"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="turn-announcement-title"
            aria-describedby="turn-announcement-details"
            tabIndex={-1}
            onClick={onClose}
            onKeyDown={handleKeyDown}
        >
            <div className={yours ? 'turn-announcement-card is-yours' : 'turn-announcement-card'}>
                <TokenAvatar token={token} size={72} />
                <h2 id="turn-announcement-title" className="turn-announcement-title">
                    {yours ? 'Your turn' : `${name}'s turn`}
                </h2>
                <p id="turn-announcement-details" className="turn-announcement-details">
                    {yours ? `${name} · Round ${round}` : `Round ${round}`}
                </p>
                <p className="turn-announcement-hint">Click anywhere to continue</p>
            </div>
        </div>
    );
}
