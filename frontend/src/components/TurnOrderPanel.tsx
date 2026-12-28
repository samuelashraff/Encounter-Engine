import { useRef, useState, type KeyboardEvent, type Ref } from 'react';
import {
    Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, ListItemIcon, Menu, MenuItem, Tooltip,
} from '@mui/material';
import CasinoOutlined from '@mui/icons-material/CasinoOutlined';
import KeyboardArrowDownRounded from '@mui/icons-material/KeyboardArrowDownRounded';
import KeyboardArrowUpRounded from '@mui/icons-material/KeyboardArrowUpRounded';
import KeyboardDoubleArrowLeft from '@mui/icons-material/KeyboardDoubleArrowLeft';
import KeyboardDoubleArrowRight from '@mui/icons-material/KeyboardDoubleArrowRight';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import PlayArrowRounded from '@mui/icons-material/PlayArrowRounded';
import SkipNextRounded from '@mui/icons-material/SkipNextRounded';
import SkipPreviousRounded from '@mui/icons-material/SkipPreviousRounded';
import StopCircleOutlined from '@mui/icons-material/StopCircleOutlined';
import type { Combat, Member, Token } from '../types/events';
import { useSnackbar } from '../context/useSnackbar';
import { canAct, combatEntries, MAX_INITIATIVE, MIN_INITIATIVE, monsterCounts, parseInitiative, tokenName, upNext } from '../utils/combat';
import { rollD20 } from '../utils/dice';
import { canEndTurn, canRunCombat, canSetInitiative } from '../utils/permissions';
import TokenAvatar from './TokenAvatar';
import '../styles/TurnOrderPanel.css';

interface TurnOrderPanelProps {
    combat: Combat;
    tokens: Token[];
    you: Member | null;
    /** Rejects with the server's error (shown by the caller). */
    onSetInitiative: (tokenId: string, initiative: number | null) => Promise<void>;
    onMoveInOrder: (tokenId: string, direction: 'up' | 'down') => void;
    onBegin: () => void;
    /** The DM's Next turn, or a player's End my turn. */
    onNextTurn: () => void;
    onPreviousTurn: () => void;
    onEndCombat: () => void;
    /** Pan the board to a token. */
    onFind: (tokenId: string) => void;
}

/**
 * The box for a final initiative: saved on Enter or when you leave it, put back on Escape.
 * Keyed by the server's value, so it starts afresh whenever that changes.
 */
function InitiativeBox({ value, label, onCommit, inputRef }: {
    value: number | null;
    label: string;
    onCommit: (initiative: number | null) => Promise<void>;
    inputRef?: Ref<HTMLInputElement>;
}) {
    const showSnackbar = useSnackbar();
    const shown = value === null ? '' : String(value);
    const [text, setText] = useState(shown);
    const cancelled = useRef(false);

    function commit() {
        if (cancelled.current) {
            cancelled.current = false;
            setText(shown);
            return;
        }
        const parsed = parseInitiative(text);
        if (parsed === undefined) {
            showSnackbar(`Initiative is a whole number from ${MIN_INITIATIVE} to ${MAX_INITIATIVE}.`, 'error');
            setText(shown);
            return;
        }
        if (parsed !== value) onCommit(parsed).catch(() => setText(shown));
    }

    function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
            cancelled.current = true;
            e.currentTarget.blur();
        }
    }

    return (
        <input
            ref={inputRef}
            className="turn-initiative-input"
            inputMode="numeric"
            maxLength={3}
            placeholder="–"
            aria-label={`Initiative for ${label}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={handleKeyDown}
            onClick={(e) => e.stopPropagation()}
        />
    );
}

interface EntryProps {
    token: Token;
    name: string;
    /** The number, when this viewer may see it (players don't see monsters'). */
    initiative: number | undefined;
    unrolled: boolean;
    editable: boolean;
    showDice: boolean;
    active: boolean;
    next: boolean;
    mine: boolean;
    /** Whether the DM can swap it with the entry above / below (same initiative). */
    canMoveUp: boolean;
    canMoveDown: boolean;
    onSetInitiative: (initiative: number | null) => Promise<void>;
    onMove: (direction: 'up' | 'down') => void;
    onFind: () => void;
}

function Entry({
    token, name, initiative, unrolled, editable, showDice, active, next, mine, canMoveUp, canMoveDown,
    onSetInitiative, onMove, onFind,
}: EntryProps) {
    const [rolled, setRolled] = useState<number | null>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const down = !canAct(token);
    const meta = [
        active && mine ? 'Your turn' : null,
        next ? 'Up next' : null,
        down ? 'Down' : null,
        mine && !active ? 'You' : null,
        rolled !== null ? `rolled ${rolled}` : null,
    ].filter(Boolean).join(' · ');

    const classes = ['turn-entry', active && 'is-active', down && 'is-down'].filter(Boolean).join(' ');
    return (
        <li className={classes} aria-current={active ? 'step' : undefined}>
            <button type="button" className="turn-entry-main" onClick={onFind} title={`Find ${name} on the board`}>
                <span className="turn-entry-marker" aria-hidden="true">{active && <PlayArrowRounded fontSize="small" />}</span>
                <TokenAvatar token={token} />
                <span className="turn-entry-text">
                    <span className="turn-entry-name">{name}</span>
                    {meta && <span className="turn-entry-meta">{meta}</span>}
                </span>
            </button>
            <span className="turn-entry-actions">
                {canMoveUp && (
                    <Tooltip title="Move up (tied)">
                        <IconButton size="small" aria-label={`Move ${name} up`} onClick={() => onMove('up')}>
                            <KeyboardArrowUpRounded fontSize="small" />
                        </IconButton>
                    </Tooltip>
                )}
                {canMoveDown && (
                    <Tooltip title="Move down (tied)">
                        <IconButton size="small" aria-label={`Move ${name} down`} onClick={() => onMove('down')}>
                            <KeyboardArrowDownRounded fontSize="small" />
                        </IconButton>
                    </Tooltip>
                )}
                {editable && showDice && (
                    <Tooltip title="Roll a d20">
                        <IconButton
                            size="small"
                            aria-label={`Roll a d20 for ${name}`}
                            onClick={() => {
                                setRolled(rollD20());
                                inputRef.current?.focus();
                            }}
                        >
                            <CasinoOutlined fontSize="small" />
                        </IconButton>
                    </Tooltip>
                )}
                {editable ? (
                    <InitiativeBox
                        key={String(initiative ?? '')}
                        value={initiative ?? null}
                        label={name}
                        onCommit={onSetInitiative}
                        inputRef={inputRef}
                    />
                ) : (
                    <span className="turn-initiative-value">{initiative ?? (unrolled ? '–' : '')}</span>
                )}
            </span>
        </li>
    );
}

/**
 * The turn order, docked on the right of the board while there's a combat. Everyone sees it:
 * who goes when, whose turn it is and who's up next. Players fill in their own initiative and
 * end their own turn; the DM fills in everyone's, orders ties, begins combat, moves turns on
 * and back, and ends it. Folds to a narrow rail, like the monster panel.
 */
export default function TurnOrderPanel({
    combat, tokens, you, onSetInitiative, onMoveInOrder, onBegin, onNextTurn, onPreviousTurn, onEndCombat, onFind,
}: TurnOrderPanelProps) {
    const [collapsed, setCollapsed] = useState(false);
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
    const [confirmingEnd, setConfirmingEnd] = useState(false);

    const dm = canRunCombat(you);
    const rolling = combat.phase === 'rolling';
    const counts = monsterCounts(tokens);
    const { ordered, unrolled } = combatEntries(combat, tokens);
    const turnToken = tokens.find((t) => t.id === combat.turn);
    const nextId = rolling ? null : upNext(combat.turn, ordered);
    const isMine = (t: Token) => t.kind === 'player' && t.owner === you?.id;
    const initiativeOf = (t: Token) => combat.initiative[t.id];

    if (collapsed) {
        return (
            <aside className="turn-panel is-collapsed" aria-label="Turn order">
                <Tooltip title="Show turn order" placement="left">
                    <IconButton aria-label="Show turn order" onClick={() => setCollapsed(false)}>
                        <KeyboardDoubleArrowLeft />
                    </IconButton>
                </Tooltip>
                <span className="turn-panel-rail-label" aria-hidden="true">
                    {rolling ? 'Turn order' : `Turn order · Round ${combat.round}`}
                </span>
            </aside>
        );
    }

    const renderEntry = (token: Token, index: number, list: Token[], inOrder: boolean) => {
        const initiative = initiativeOf(token);
        const tied = (other: Token | undefined) =>
            dm && inOrder && other !== undefined && initiativeOf(other) === initiative;
        return (
            <Entry
                key={token.id}
                token={token}
                name={tokenName(token, counts)}
                initiative={initiative}
                unrolled={!inOrder}
                editable={canSetInitiative(you, token)}
                showDice={rolling || !inOrder}
                active={!rolling && token.id === combat.turn}
                next={token.id === nextId}
                mine={isMine(token)}
                canMoveUp={tied(list[index - 1])}
                canMoveDown={tied(list[index + 1])}
                onSetInitiative={(value) => onSetInitiative(token.id, value)}
                onMove={(direction) => onMoveInOrder(token.id, direction)}
                onFind={() => onFind(token.id)}
            />
        );
    };

    const anyoneCanAct = ordered.some(canAct);
    let footer;
    if (rolling) {
        footer = dm ? (
            <>
                <Button variant="contained" fullWidth onClick={onBegin} disabled={!anyoneCanAct}>Begin combat</Button>
                <p className="turn-panel-hint">
                    {anyoneCanAct ? 'Anyone still without a number can join in later.' : 'Fill in at least one initiative first.'}
                </p>
            </>
        ) : (
            <p className="turn-panel-hint">Fill in your initiative. The DM begins combat when everyone's ready.</p>
        );
    } else if (dm) {
        footer = (
            <div className="turn-panel-buttons">
                <Button variant="outlined" color="inherit" startIcon={<SkipPreviousRounded />} onClick={onPreviousTurn}
                    sx={{ borderColor: 'divider' }}>
                    Back
                </Button>
                <Button variant="contained" endIcon={<SkipNextRounded />} onClick={onNextTurn} sx={{ flex: 1 }}>
                    Next turn
                </Button>
            </div>
        );
    } else if (turnToken && isMine(turnToken) && canEndTurn(you, turnToken)) {
        footer = <Button variant="contained" fullWidth endIcon={<SkipNextRounded />} onClick={onNextTurn}>End my turn</Button>;
    } else {
        footer = (
            <p className="turn-panel-hint">
                {turnToken ? `Waiting for ${tokenName(turnToken, counts)}…` : 'Waiting for the DM…'}
            </p>
        );
    }

    return (
        <aside className="turn-panel" aria-label="Turn order">
            <div className="turn-panel-header">
                <div>
                    <h2 className="turn-panel-title">Turn order</h2>
                    <p className="turn-panel-subtitle">{rolling ? 'Roll for initiative' : `Round ${combat.round}`}</p>
                </div>
                <div className="turn-panel-header-actions">
                    {dm && (
                        <IconButton
                            aria-label="Combat menu"
                            aria-haspopup="menu"
                            aria-expanded={menuAnchor ? 'true' : undefined}
                            onClick={(e) => setMenuAnchor(e.currentTarget)}
                            sx={{ color: 'text.secondary' }}
                        >
                            <MoreHoriz />
                        </IconButton>
                    )}
                    <Tooltip title="Hide turn order">
                        <IconButton aria-label="Hide turn order" onClick={() => setCollapsed(true)} sx={{ color: 'text.secondary' }}>
                            <KeyboardDoubleArrowRight />
                        </IconButton>
                    </Tooltip>
                </div>
            </div>

            <div className="turn-panel-list">
                {ordered.length > 0 && (
                    <ol className="turn-entries">
                        {ordered.map((token, index) => renderEntry(token, index, ordered, true))}
                    </ol>
                )}
                {unrolled.length > 0 && (
                    <>
                        <h3 className="turn-panel-section">{rolling ? 'Still to roll' : 'No initiative yet'}</h3>
                        <ul className="turn-entries">
                            {unrolled.map((token, index) => renderEntry(token, index, unrolled, false))}
                        </ul>
                    </>
                )}
                {ordered.length === 0 && unrolled.length === 0 && (
                    <p className="turn-panel-hint">Nobody's on the board yet.</p>
                )}
            </div>

            <div className="turn-panel-footer">{footer}</div>

            <Menu
                anchorEl={menuAnchor}
                open={!!menuAnchor}
                onClose={() => setMenuAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: 1, minWidth: 200, border: 1, borderColor: 'divider' } } }}
            >
                <MenuItem
                    onClick={() => {
                        setMenuAnchor(null);
                        setConfirmingEnd(true);
                    }}
                >
                    <ListItemIcon><StopCircleOutlined fontSize="small" /></ListItemIcon>
                    End combat
                </MenuItem>
            </Menu>

            <Dialog open={confirmingEnd} onClose={() => setConfirmingEnd(false)} maxWidth="xs" fullWidth aria-labelledby="end-combat-title">
                <DialogTitle id="end-combat-title">End combat?</DialogTitle>
                <DialogContent>
                    <p className="turn-panel-dialog-text">
                        The turn order and everyone's initiative are cleared. The tokens stay where they are.
                    </p>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2.5 }}>
                    <Button color="inherit" onClick={() => setConfirmingEnd(false)}>Keep fighting</Button>
                    <Button
                        variant="contained"
                        onClick={() => {
                            setConfirmingEnd(false);
                            onEndCombat();
                        }}
                    >
                        End combat
                    </Button>
                </DialogActions>
            </Dialog>
        </aside>
    );
}
