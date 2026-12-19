import { useEffect, useMemo, useRef, useState } from 'react';
import { BACKEND_URL } from '../config';
import type { Monster } from '../types/monster';
import { MONSTER_DRAG_TYPE, formatChallengeRating, monsterImageUrl, monsterInitials } from '../utils/monster';
import monsterIcon from '../assets/images/MonsterToolboxIcon.png';

type LoadState = 'loading' | 'ready' | 'error';

// The backend answers 503 while it is still loading its catalog, so retry for a while.
const RETRY_DELAY_MS = 2000;
const MAX_ATTEMPTS = 15;

function MonsterAvatar({ monster }: { monster: Monster }) {
    const [failed, setFailed] = useState(false);
    const src = monsterImageUrl(monster);

    if (!src || failed) {
        return (
            <div className="monster-toolbox-avatar monster-toolbox-avatar-fallback" aria-hidden="true">
                {monsterInitials(monster.name)}
            </div>
        );
    }
    return (
        <img
            src={src}
            alt=""
            loading="lazy"
            draggable={false}
            className="monster-toolbox-avatar"
            onError={() => setFailed(true)}
        />
    );
}

function MonsterRow({ monster }: { monster: Monster }) {
    const meta = [
        monster.cr != null ? `CR ${formatChallengeRating(monster.cr)}` : null,
        monster.type,
    ].filter(Boolean).join(' · ');

    return (
        <div
            className="monster-toolbox-item"
            draggable
            title={`Drag ${monster.name} onto the board`}
            onDragStart={(e) => {
                // Only the index travels; the server looks up the monster's details itself.
                e.dataTransfer.setData(MONSTER_DRAG_TYPE, monster.index);
            }}
        >
            <MonsterAvatar monster={monster} />
            <div className="monster-toolbox-text">
                <span className="monster-toolbox-name">{monster.name}</span>
                {meta && <span className="monster-toolbox-meta">{meta}</span>}
            </div>
        </div>
    );
}

export default function MonsterToolbox() {
    const [open, setOpen] = useState(false);
    const [monsters, setMonsters] = useState<Monster[]>([]);
    const [loadState, setLoadState] = useState<LoadState>('loading');
    const [query, setQuery] = useState('');
    const ref = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        let cancelled = false;
        let retryTimer: ReturnType<typeof setTimeout> | undefined;

        async function load(attempt: number) {
            try {
                const response = await fetch(`${BACKEND_URL}/monsters`);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const data: Monster[] = await response.json();
                if (cancelled) return;
                setMonsters(data);
                setLoadState('ready');
            } catch {
                if (cancelled) return;
                if (attempt + 1 >= MAX_ATTEMPTS) {
                    setLoadState('error');
                    return;
                }
                retryTimer = setTimeout(() => load(attempt + 1), RETRY_DELAY_MS);
            }
        }

        load(0);
        return () => {
            cancelled = true;
            clearTimeout(retryTimer);
        };
    }, []);

    const filtered = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? monsters.filter((m) => m.name.toLowerCase().includes(q)) : monsters;
    }, [monsters, query]);

    // close when clicking outside
    useEffect(() => {
        function handleClick(e: MouseEvent) {
            if (open && ref.current && !ref.current.contains(e.target as Node)) {
                setOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClick);
        return () => document.removeEventListener('mousedown', handleClick);
    }, [open]);

    return (
        <div className="monster-toolbox-root" ref={ref}>
            <button
                className="monster-toolbox-button"
                onClick={() => setOpen(o => !o)}
                aria-label="Open monster toolbox"
            >
                <img src={monsterIcon} alt="Monster Toolbox" />
            </button>

            {open && (
                <div className="monster-toolbox-popup" role="dialog" aria-label="Monsters list">
                    <div className="monster-toolbox-header">Monsters</div>
                    <input
                        className="monster-toolbox-search"
                        type="search"
                        placeholder="Search monsters…"
                        aria-label="Search monsters"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        autoFocus
                    />
                    <div className="monster-toolbox-list">
                        {loadState === 'loading' && (
                            <div className="monster-toolbox-status">Loading monsters…</div>
                        )}
                        {loadState === 'error' && (
                            <div className="monster-toolbox-status">Couldn't load monsters. Is the backend running?</div>
                        )}
                        {loadState === 'ready' && filtered.length === 0 && (
                            <div className="monster-toolbox-status">No monsters match "{query.trim()}".</div>
                        )}
                        {loadState === 'ready' && filtered.map((m) => (
                            <MonsterRow key={m.index} monster={m} />
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
