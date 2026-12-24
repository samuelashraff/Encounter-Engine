import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
    Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, ToggleButton,
    ToggleButtonGroup,
} from '@mui/material';
import AutoStoriesOutlined from '@mui/icons-material/AutoStoriesOutlined';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import type { ChooseRolePayload, Role } from '../types/events';
import { errorMessage } from '../utils/socketRequest';
import { getSavedCharacterName } from '../utils/characterName';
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
 * playing)? It can't be dismissed, only answered or left.
 */
export default function RoleDialog({ open, dmTaken, onChoose }: RoleDialogProps) {
    const [selected, setSelected] = useState<Role>('player');
    const [name, setName] = useState(getSavedCharacterName);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // If someone else takes the DM role while this is open, only "player" is left.
    const role: Role = dmTaken ? 'player' : selected;
    const trimmed = name.trim();
    const canSubmit = !submitting && (role === 'dm' || trimmed.length > 0);

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (!canSubmit) return;
        setSubmitting(true);
        setError(null);
        try {
            await onChoose(role === 'dm' ? { role: 'dm' } : { role: 'player', name: trimmed });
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
                        <ToggleButton value="dm" sx={ROLE_OPTION_SX}>
                            <AutoStoriesOutlined aria-hidden="true" />
                            <span className="role-option-text">
                                <span className="role-option-title">I'm the DM</span>
                                <span className="role-option-hint">Run the encounter. You won't play a character.</span>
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

                {role === 'player' && (
                    <TextField
                        label="Character name"
                        placeholder="e.g. Thorin"
                        fullWidth
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        slotProps={{ htmlInput: { maxLength: MAX_NAME_LENGTH } }}
                    />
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
