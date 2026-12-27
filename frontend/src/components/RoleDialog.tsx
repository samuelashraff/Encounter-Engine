import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
    Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton,
    ToggleButtonGroup,
} from '@mui/material';
import AutoStoriesOutlined from '@mui/icons-material/AutoStoriesOutlined';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import type { ChooseRolePayload, Role } from '../types/events';
import { errorMessage } from '../utils/errors';
import { getSavedCharacterName } from '../utils/characterName';
import { MAX_HP, parseWholeNumber } from '../utils/hp';
import { useAuth } from '../context/useAuth';
import '../styles/RoleDialog.css';

const MAX_NAME_LENGTH = 30; // the server's limit

// The two role choices, as big cards: icon on the left, title and hint beside it.
const ROLE_OPTION_SX = { justifyContent: 'flex-start', gap: 1.5, px: 2, py: 1.5, textAlign: 'left' } as const;

interface RoleDialogProps {
    open: boolean;
    /** Once someone is the DM, everyone else joins as a player. */
    dmTaken: boolean;
    /** Rejects with the server's error (e.g. someone else just took the DM role). */
    onChoose: (choice: ChooseRolePayload) => Promise<void>;
}

/**
 * Asked once per session, right after joining: are you the DM or a player (and who are you
 * playing)? It can't be dismissed, only answered or left. Being the DM needs an account.
 */
export default function RoleDialog({ open, dmTaken, onChoose }: RoleDialogProps) {
    const { user } = useAuth();
    const location = useLocation();
    const [selected, setSelected] = useState<Role>('player');
    const [name, setName] = useState(getSavedCharacterName);
    // Current HP follows max HP until it's edited (most characters start the fight unhurt).
    const [maxHp, setMaxHp] = useState('');
    const [currentHp, setCurrentHp] = useState<string | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // If someone else takes the DM role while this is open (or you're not logged in), only
    // "player" is left.
    const role: Role = dmTaken || !user ? 'player' : selected;
    const trimmed = name.trim();
    const currentText = currentHp ?? maxHp;
    const maxValue = parseWholeNumber(maxHp, 1, MAX_HP);
    const currentValue = parseWholeNumber(currentText, 0, maxValue ?? MAX_HP);
    const playerReady = trimmed.length > 0 && maxValue !== null && currentValue !== null;
    const canSubmit = !submitting && (role === 'dm' || playerReady);

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        let choice: ChooseRolePayload;
        if (role === 'dm') {
            choice = { role: 'dm' };
        } else if (playerReady && maxValue !== null && currentValue !== null) {
            choice = { role: 'player', name: trimmed, max_hp: maxValue, current_hp: currentValue };
        } else {
            return;
        }
        if (submitting) return;
        setSubmitting(true);
        setError(null);
        try {
            await onChoose(choice);
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <Dialog
            open={open}
            maxWidth="xs"
            fullWidth
            disableEscapeKeyDown
            slotProps={{ paper: { component: 'form', onSubmit: handleSubmit } }}
            aria-labelledby="role-dialog-title"
        >
            <DialogTitle id="role-dialog-title">
                {dmTaken ? 'Who are you playing?' : 'How are you joining?'}
            </DialogTitle>
            {/* pt: room for the text field's floating label (MUI zeroes it after a title). */}
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                {dmTaken ? (
                    <p className="role-dialog-text">The DM is already here, so you're joining as a player.</p>
                ) : (
                    <ToggleButtonGroup
                        exclusive
                        fullWidth
                        orientation="vertical"
                        value={role}
                        onChange={(_e, value: Role | null) => value && setSelected(value)}
                        aria-label="Your role"
                    >
                        <ToggleButton value="dm" disabled={!user} sx={ROLE_OPTION_SX}>
                            <AutoStoriesOutlined aria-hidden="true" />
                            <span className="role-option-text">
                                <span className="role-option-title">I'm the DM</span>
                                <span className="role-option-hint">
                                    {user ? "Run the encounter. You won't play a character." : 'Needs an account.'}
                                </span>
                            </span>
                        </ToggleButton>
                        <ToggleButton value="player" sx={ROLE_OPTION_SX}>
                            <PersonOutlineRounded aria-hidden="true" />
                            <span className="role-option-text">
                                <span className="role-option-title">I'm a player</span>
                                <span className="role-option-hint">Play a character in the encounter.</span>
                            </span>
                        </ToggleButton>
                    </ToggleButtonGroup>
                )}
                {!dmTaken && !user && (
                    <p className="role-dialog-text">
                        Running this game?{' '}
                        <Link to="/login" state={{ from: location.pathname }} className="role-dialog-link">
                            Log in
                        </Link>{' '}
                        to be the DM, then you'll come straight back here.
                    </p>
                )}

                {role === 'player' && (
                    <>
                        <TextField
                            label="Character name"
                            placeholder="e.g. Thorin"
                            fullWidth
                            autoFocus
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            slotProps={{ htmlInput: { maxLength: MAX_NAME_LENGTH } }}
                        />
                        <div className="role-dialog-hp">
                            <TextField
                                label="Max HP"
                                placeholder="e.g. 30"
                                value={maxHp}
                                onChange={(e) => setMaxHp(e.target.value)}
                                error={maxHp !== '' && maxValue === null}
                                helperText={maxHp !== '' && maxValue === null ? `1 to ${MAX_HP}` : ' '}
                                slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 4 } }}
                            />
                            <TextField
                                label="Current HP"
                                value={currentText}
                                onChange={(e) => setCurrentHp(e.target.value)}
                                error={currentText !== '' && currentValue === null}
                                helperText={currentText !== '' && currentValue === null
                                    ? (maxValue !== null ? `0 to ${maxValue}` : 'A whole number')
                                    : ' '}
                                slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 4 } }}
                            />
                        </div>
                    </>
                )}

                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ justifyContent: 'space-between', px: 3, pb: 2.5 }}>
                <Button component={Link} to="/" color="inherit">Leave session</Button>
                <Button type="submit" variant="contained" disabled={!canSubmit}>
                    {role === 'dm' ? 'Join as DM' : trimmed ? `Join as ${trimmed}` : 'Join'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
