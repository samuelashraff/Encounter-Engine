import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField } from '@mui/material';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import type { EncounterSummary } from '../types/events';
import { errorMessage } from '../utils/errors';
import { monsterCount } from '../utils/encounters';
import { request } from '../utils/socketRequest';
import '../styles/EncounterDialogs.css';

const MAX_NAME_LENGTH = 60; // the server's limit

interface SaveEncounterDialogProps {
    /** Suggested name (the session's title). */
    defaultName: string;
    /** How many monsters are on the board now. */
    monstersOnBoard: number;
    onClose: () => void;
}

/**
 * The DM saves the monsters on the board (what each is, where it stands, its max HP) to their
 * account, to load onto any of their sessions later. Saving under a name already used replaces
 * that encounter, which is how you update one.
 */
export default function SaveEncounterDialog({ defaultName, monstersOnBoard, onClose }: SaveEncounterDialogProps) {
    const { socket } = useSocket();
    const showSnackbar = useSnackbar();
    const [name, setName] = useState(defaultName);
    const [saved, setSaved] = useState<EncounterSummary[]>([]);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Your saved encounters, to warn before replacing one.
    useEffect(() => {
        if (!socket) return;
        let active = true;
        request(socket, 'list_encounters', {})
            .then(({ encounters }) => {
                if (active) setSaved(encounters);
            })
            .catch(() => {});
        return () => {
            active = false;
        };
    }, [socket]);

    const trimmed = name.trim();
    const replacing = saved.find((encounter) => encounter.name === trimmed);
    const canSave = !saving && trimmed !== '' && monstersOnBoard > 0;

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (!socket || !canSave) return;
        setSaving(true);
        setError(null);
        try {
            const { encounter, replaced } = await request(socket, 'save_encounter', { name: trimmed });
            showSnackbar(replaced ? `Updated “${encounter.name}”.` : `Saved “${encounter.name}” to your encounters.`);
            onClose();
        } catch (err) {
            setError(errorMessage(err));
            setSaving(false);
        }
    }

    return (
        <Dialog
            open
            onClose={() => !saving && onClose()}
            maxWidth="xs"
            fullWidth
            slotProps={{ paper: { component: 'form', onSubmit: handleSubmit } }}
            aria-labelledby="save-encounter-title"
        >
            <DialogTitle id="save-encounter-title">Save encounter</DialogTitle>
            {/* pt: room for the text field's floating label (MUI zeroes it after a title). */}
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
                {monstersOnBoard > 0 ? (
                    <p className="encounter-dialog-text">
                        Saves the {monsterCount(monstersOnBoard)} on the board: where each one stands and its
                        max HP. Load it onto any of your sessions later; the monsters come back at full health.
                    </p>
                ) : (
                    <Alert severity="info">Place some monsters on the board first, then save them here.</Alert>
                )}
                <TextField
                    label="Encounter name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoFocus
                    fullWidth
                    slotProps={{ htmlInput: { maxLength: MAX_NAME_LENGTH } }}
                />
                {replacing && (
                    <Alert severity="warning">
                        You already have an encounter called “{replacing.name}” ({monsterCount(replacing.monster_count)}).
                        Saving replaces it.
                    </Alert>
                )}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2.5 }}>
                <Button color="inherit" onClick={onClose} disabled={saving}>Cancel</Button>
                <Button type="submit" variant="contained" disabled={!canSave}>
                    {saving ? 'Saving…' : replacing ? 'Replace' : 'Save'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
