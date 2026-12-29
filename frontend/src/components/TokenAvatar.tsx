import { useState } from 'react';
import type { Token } from '../types/events';
import { monsterImageUrl, monsterInitials } from '../utils/monster';
import '../styles/TokenAvatar.css';

/**
 * A token's picture outside the board (the turn order, the turn popup): a monster's image, or
 * initials in a ring like the token's own (red for monsters, blue for players).
 */
export default function TokenAvatar({ token, size = 32 }: { token: Token; size?: number }) {
    const [failed, setFailed] = useState(false);
    const src = token.kind === 'monster' ? monsterImageUrl(token.monster) : undefined;
    const style = { width: size, height: size, fontSize: Math.round(size * 0.36) };
    if (src && !failed) {
        return <img src={src} alt="" className="token-avatar" style={style} draggable={false} onError={() => setFailed(true)} />;
    }
    const name = token.kind === 'monster' ? token.monster.name : token.name;
    return (
        <span className={`token-avatar token-avatar-initials is-${token.kind}`} style={style} aria-hidden="true">
            {monsterInitials(name)}
        </span>
    );
}
