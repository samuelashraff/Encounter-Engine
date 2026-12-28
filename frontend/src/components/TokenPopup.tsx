import { useState } from 'react';
import { Alert, Button, LinearProgress, Popover, Slider, TextField } from '@mui/material';
import type { Member, Token } from '../types/events';
import { errorMessage } from '../utils/errors';
import { formatChallengeRating } from '../utils/monster';
import { HEALTH_LABELS, MAX_HP, healthOf, isKnownHp, parseWholeNumber } from '../utils/hp';
import { canEditHp } from '../utils/permissions';
import '../styles/TokenPopup.css';

interface TokenPopupProps {
    token: Token;
    /** Where to show it, in window coordinates (beside the token). */
    anchor: { top: number; left: number };
    you: Member | null;
    /** The name to show, e.g. "Goblin 2" (defaults to the monster's or character's name). */
    displayName?: string;
    /** Each rejects with the server's error, shown in the popup. */
    onChangeHp: (delta: number) => Promise<void>;
    onSetHp: (current: number, max: number) => Promise<void>;
    onClose: () => void;
}

/** "Small humanoid · CR 1/4" for monsters; "Player character" for players. */
function describe(token: Token, you: Member | null): string {
    if (token.kind === 'player') return token.owner === you?.id ? 'Your character' : 'Player character';
    const { size, type, cr } = token.monster;
    return [[size, type].filter(Boolean).join(' '), cr != null ? `CR ${formatChallengeRating(cr)}` : null]
        .filter(Boolean).join(' · ');
}

/**
 * What you see when you click a token: who or what it is and how it's doing. The DM can change
 * anyone's HP here, a player only their own. Players only learn whether a monster is down.
 */
export default function TokenPopup({ token, anchor, you, displayName, onChangeHp, onSetHp, onClose }: TokenPopupProps) {
    const hp = token.hp;
    const known = isKnownHp(hp) ? hp : null;
    const health = healthOf(hp);
    const editable = canEditHp(you, token);
    const name = displayName ?? (token.kind === 'monster' ? token.monster.name : token.name);

    // Damage or heal: picking one reveals a slider (red or green) for the amount, from 1 to
    // the token's max HP, and a button to apply it.
    const [change, setChange] = useState<'damage' | 'heal' | null>(null);
    const [amount, setAmount] = useState(1);
    // "Set HP" form: shown on request, or straight away if the token has no HP yet.
    const [setting, setSetting] = useState(false);
    const [currentText, setCurrentText] = useState(known ? String(known.current) : '');
    const [maxText, setMaxText] = useState(known ? String(known.max) : '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const amountMax = Math.max(1, known?.max ?? 1);
    const amountValue = Math.min(amount, amountMax);
    const maxValue = parseWholeNumber(maxText, 1, MAX_HP);
    const currentValue = parseWholeNumber(currentText, 0, maxValue ?? MAX_HP);
    const showSetForm = editable && (setting || hp === null);

    async function run(action: () => Promise<void>, after?: () => void) {
        setBusy(true);
        setError(null);
        try {
            await action();
            after?.();
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setBusy(false);
        }
    }

    return (
        <Popover
            open
            onClose={onClose}
            anchorReference="anchorPosition"
            anchorPosition={anchor}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            slotProps={{ paper: { sx: { width: 280, p: 2, border: 1, borderColor: 'divider' }, 'aria-labelledby': 'token-popup-name' } }}
        >
            <div className="token-popup">
                <div>
                    <h2 id="token-popup-name" className="token-popup-name">{name}</h2>
                    <p className="token-popup-meta">{describe(token, you)}</p>
                </div>

                {known ? (
                    <div className="token-popup-hp">
                        <div className="token-popup-hp-row">
                            <span className="token-popup-hp-value">
                                {known.current}<span className="token-popup-hp-max"> / {known.max} HP</span>
                            </span>
                            {health !== 'healthy' && (
                                <span className={`token-popup-status is-${health}`}>{HEALTH_LABELS[health]}</span>
                            )}
                        </div>
                        <LinearProgress
                            variant="determinate"
                            value={(known.current / known.max) * 100}
                            aria-label={`${known.current} of ${known.max} hit points`}
                            color={health === 'healthy' ? 'success' : 'error'}
                            sx={{ height: 6, borderRadius: 3, bgcolor: 'background.raised' }}
                        />
                    </div>
                ) : (
                    <div className="token-popup-hp-row">
                        <span className={`token-popup-status is-${health}`}>{HEALTH_LABELS[health]}</span>
                        {hp !== null && <span className="token-popup-note">Only the DM sees a monster's HP.</span>}
                    </div>
                )}

                {editable && known && change === null && (
                    <div className="token-popup-actions">
                        <Button variant="outlined" color="error" onClick={() => setChange('damage')}>Damage</Button>
                        <Button variant="outlined" color="success" onClick={() => setChange('heal')}>Heal</Button>
                    </div>
                )}
                {editable && known && change !== null && (
                    <div className="token-popup-change">
                        <div className="token-popup-amount">
                            <span id="token-popup-amount-label">{change === 'damage' ? 'Damage' : 'Heal'}</span>
                            <span className={`token-popup-amount-value is-${change}`}>{amountValue}</span>
                        </div>
                        <Slider
                            value={amountValue}
                            min={1}
                            max={amountMax}
                            step={1}
                            color={change === 'damage' ? 'error' : 'success'}
                            onChange={(_e, value) => setAmount(value as number)}
                            // The mouse wheel nudges it by one, for precise amounts on a big range.
                            onWheel={(e) => setAmount(Math.min(amountMax, Math.max(1, amountValue + (e.deltaY < 0 ? 1 : -1))))}
                            aria-labelledby="token-popup-amount-label"
                            valueLabelDisplay="auto"
                            sx={{ mx: 1, width: 'auto' }}
                        />
                        <div className="token-popup-actions">
                            <Button color="inherit" disabled={busy} onClick={() => setChange(null)} sx={{ color: 'text.secondary' }}>
                                Cancel
                            </Button>
                            <Button
                                variant="contained"
                                color={change === 'damage' ? 'error' : 'success'}
                                disabled={busy}
                                onClick={() => run(
                                    () => onChangeHp(change === 'damage' ? -amountValue : amountValue),
                                    () => setChange(null),
                                )}
                            >
                                {`${change === 'damage' ? 'Deal' : 'Heal'} ${amountValue} ${amountValue === 1 ? 'hit point' : 'hit points'}`}
                            </Button>
                        </div>
                    </div>
                )}

                {showSetForm ? (
                    <div className="token-popup-set">
                        <TextField
                            label="Current HP"
                            size="small"
                            value={currentText}
                            onChange={(e) => setCurrentText(e.target.value)}
                            error={currentText !== '' && currentValue === null}
                            slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 4 } }}
                        />
                        <TextField
                            label="Max HP"
                            size="small"
                            value={maxText}
                            onChange={(e) => setMaxText(e.target.value)}
                            error={maxText !== '' && maxValue === null}
                            slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 4 } }}
                        />
                        <Button
                            variant="contained"
                            disabled={busy || currentValue === null || maxValue === null}
                            onClick={() => currentValue !== null && maxValue !== null
                                && run(() => onSetHp(currentValue, maxValue), () => setSetting(false))}
                        >
                            Save
                        </Button>
                    </div>
                ) : editable && (
                    <Button size="small" color="inherit" onClick={() => setSetting(true)} sx={{ alignSelf: 'flex-start', color: 'text.secondary' }}>
                        Set HP…
                    </Button>
                )}

                {error && <Alert severity="error">{error}</Alert>}
            </div>
        </Popover>
    );
}
