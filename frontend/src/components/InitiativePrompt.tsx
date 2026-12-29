import { useState, type FormEvent } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material';
import CasinoOutlined from '@mui/icons-material/CasinoOutlined';
import { errorMessage } from '../utils/errors';
import { MAX_INITIATIVE, MIN_INITIATIVE, parseInitiative } from '../utils/combat';
import { rollD20 } from '../utils/dice';
import '../styles/InitiativePrompt.css';

interface InitiativePromptProps {
    /** The character's name. */
    name: string;
    /** Rejects with the server's error, shown in the dialog. */
    onSubmit: (initiative: number) => Promise<void>;
    /** Not now: they can still fill it in from the turn order. */
    onLater: () => void;
}

/**
 * Asks a player for their initiative when the DM starts combat (or when they join one without a
 * number). Roll a d20 here or with real dice; either way they type the final total, since the
 * app adds no modifiers (other rules may change them).
 */
export default function InitiativePrompt({ name, onSubmit, onLater }: InitiativePromptProps) {
    const [rolled, setRolled] = useState<number | null>(null);
    const [text, setText] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const value = parseInitiative(text);
    const valid = typeof value === 'number';

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (!valid || submitting) return;
        setSubmitting(true);
        setError(null);
        try {
            await onSubmit(value);
            // The dialog closes once the turn order shows their number.
        } catch (err) {
            setError(errorMessage(err));
            setSubmitting(false);
        }
    }

    return (
        <Dialog
            open
            onClose={onLater}
            maxWidth="xs"
            fullWidth
            slotProps={{ paper: { component: 'form', onSubmit: handleSubmit } }}
            aria-labelledby="initiative-prompt-title"
        >
            <DialogTitle id="initiative-prompt-title">Roll for initiative</DialogTitle>
            {/* pt: room for the text field's floating label (MUI zeroes it after a title). */}
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                <p className="initiative-prompt-text">
                    Combat has started. Roll a d20 for {name}, add your initiative bonus, and enter the total.
                </p>
                <div className="initiative-prompt-roll">
                    <Button
                        variant="outlined"
                        color="inherit"
                        startIcon={<CasinoOutlined />}
                        onClick={() => setRolled(rollD20())}
                        sx={{ borderColor: 'divider', flex: 'none' }}
                    >
                        Roll d20
                    </Button>
                    <span className="initiative-prompt-rolled" aria-live="polite">
                        {rolled !== null && <>You rolled <strong>{rolled}</strong></>}
                    </span>
                </div>
                <TextField
                    label="Your initiative"
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    autoFocus
                    fullWidth
                    error={text.trim() !== '' && !valid}
                    helperText={`The total, from ${MIN_INITIATIVE} to ${MAX_INITIATIVE}.`}
                    slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 3 } }}
                />
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2.5 }}>
                <Button color="inherit" onClick={onLater} disabled={submitting}>Later</Button>
                <Button type="submit" variant="contained" disabled={!valid || submitting}>
                    {submitting ? 'Saving…' : 'Done'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
