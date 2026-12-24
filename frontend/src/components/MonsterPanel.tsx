import { useEffect, useMemo, useState } from 'react';
import { IconButton, Tooltip, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import KeyboardDoubleArrowLeft from '@mui/icons-material/KeyboardDoubleArrowLeft';
import KeyboardDoubleArrowRight from '@mui/icons-material/KeyboardDoubleArrowRight';
import SearchRounded from '@mui/icons-material/SearchRounded';
import { BACKEND_URL } from '../config';
import type { Monster } from '../types/monster';
import { MONSTER_DRAG_TYPE, formatChallengeRating, monsterImageUrl, monsterInitials } from '../utils/monster';
import '../styles/MonsterPanel.css';

type LoadState = 'loading' | 'ready' | 'error';

// The backend answers 503 while it is still loading its catalog, so retry for a while.
const RETRY_DELAY_MS = 2000;
const MAX_ATTEMPTS = 15;

function MonsterAvatar({ monster }: { monster: Monster }) {
    const [failed, setFailed] = useState(false);
    const src = monsterImageUrl(monster);

    if (!src || failed) {
        return (
            <div className="monster-avatar monster-avatar-fallback" aria-hidden="true">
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
            className="monster-avatar"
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
            className="monster-row"
            role="listitem"
            draggable
            title={`Drag ${monster.name} onto the board`}
            onDragStart={(e) => {
                // Only the index travels; the server looks up the monster's details itself.
                e.dataTransfer.setData(MONSTER_DRAG_TYPE, monster.index);
            }}
        >
            <MonsterAvatar monster={monster} />
            <div className="monster-row-text">
                <span className="monster-row-name">{monster.name}</span>
                {meta && <span className="monster-row-meta">{meta}</span>}
            </div>
        </div>
    );
}

/** The monster catalog, docked on the left of the board. Collapses to a narrow rail. */
export default function MonsterPanel() {
    // Start collapsed on phones, where the board needs the room.
    const isSmallScreen = useMediaQuery(useTheme().breakpoints.down('sm'), { noSsr: true });
    const [collapsed, setCollapsed] = useState(isSmallScreen);
    const [monsters, setMonsters] = useState<Monster[]>([]);
    const [loadState, setLoadState] = useState<LoadState>('loading');
    const [query, setQuery] = useState('');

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

    if (collapsed) {
        return (
            <aside className="monster-panel is-collapsed" aria-label="Monsters">
                <Tooltip title="Show monsters" placement="right">
                    <IconButton aria-label="Show monster panel" onClick={() => setCollapsed(false)}>
                        <KeyboardDoubleArrowRight />
                    </IconButton>
                </Tooltip>
                <span className="monster-panel-rail-label" aria-hidden="true">Monsters</span>
            </aside>
        );
    }

    return (
        <aside className="monster-panel" aria-label="Monsters">
            <div className="monster-panel-header">
                <h2 className="monster-panel-title">Monsters</h2>
                <Tooltip title="Hide monsters">
                    <IconButton aria-label="Hide monster panel" onClick={() => setCollapsed(true)} sx={{ color: 'text.secondary' }}>
                        <KeyboardDoubleArrowLeft />
                    </IconButton>
                </Tooltip>
            </div>
            <label className="monster-panel-search">
                <SearchRounded fontSize="small" aria-hidden="true" />
                <input
                    type="search"
                    placeholder="Search monsters…"
                    aria-label="Search monsters"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
            </label>
            <div className="monster-panel-list" role="list">
                {loadState === 'loading' && (
                    <div className="monster-panel-status">Loading monsters…</div>
                )}
                {loadState === 'error' && (
                    <div className="monster-panel-status">Couldn't load monsters. Is the backend running?</div>
                )}
                {loadState === 'ready' && filtered.length === 0 && (
                    <div className="monster-panel-status">No monsters match "{query.trim()}".</div>
                )}
                {loadState === 'ready' && filtered.map((m) => (
                    <MonsterRow key={m.index} monster={m} />
                ))}
            </div>
            <p className="monster-panel-hint">Drag a monster onto the board to place it.</p>
        </aside>
    );
}
