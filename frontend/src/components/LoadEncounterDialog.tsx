import { useEffect, useState } from 'react';
import { Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip } from '@mui/material';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import type { EncounterSummary } from '../types/events';
import { errorMessage } from '../utils/errors';
import { monsterCount } from '../utils/encounters';
import { request } from '../utils/socketRequest';
import { timeAgo } from '../utils/timeAgo';
import '../styles/EncounterDialogs.css';

interface LoadEncounterDialogProps {
    /** How many monsters are on the board now (loading replaces them). */
    monstersOnBoard: number;
    onClose: () => void;
}

/**
 * The DM's saved encounters: load one onto this session's board (it replaces the monsters
 * there; players' tokens stay put), or delete one.
 */
export default function LoadEncounterDialog({ monstersOnBoard, onClose }: LoadEncounterDialogProps) {
    const { socket } = useSocket();
    const showSnackbar = useSnackbar();
    const [encounters, setEncounters] = useState<EncounterSummary[] | null>(null); // null: loading
    const [busy, setBusy] = useState(false);
    const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!socket) return;
        let active = true;
        request(socket, 'list_encounters', {})
            .then((reply) => {
                if (active) setEncounters(reply.encounters);
            })
            .catch((err) => {
                if (!active) return;
                setEncounters([]);
                setError(errorMessage(err));
            });
        return () => {
            active = false;
        };
    }, [socket]);

    async function load(encounter: EncounterSummary) {
        if (!socket) return;
        setBusy(true);
        setError(null);
        try {
            const { placed, skipped } = await request(socket, 'load_encounter', { encounter_id: encounter.id });
            if (skipped === 0) {
                showSnackbar(`Loaded “${encounter.name}”: ${monsterCount(placed)}.`);
            } else {
                showSnackbar(
                    `Loaded “${encounter.name}”: ${monsterCount(placed)}. ${monsterCount(skipped)} left out: a player's token is in the way.`,
                    'warning',
                );
            }
            onClose();
        } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    async function remove(encounter: EncounterSummary) {
        if (!socket) return;
        setBusy(true);
        setError(null);
        try {
            await request(socket, 'delete_encounter', { encounter_id: encounter.id });
            setEncounters((prev) => prev && prev.filter((e) => e.id !== encounter.id));
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setConfirmingDelete(null);
            setBusy(false);
        }
    }

    return (
        <Dialog open onClose={() => !busy && onClose()} maxWidth="sm" fullWidth aria-labelledby="load-encounter-title">
            <DialogTitle id="load-encounter-title">Load encounter</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {monstersOnBoard > 0 && !!encounters?.length && (
                    <Alert severity="info">
                        Loading replaces the {monsterCount(monstersOnBoard)} on the board. Players' tokens stay
                        where they are.
                    </Alert>
                )}
                {encounters === null && (
                    <div className="encounter-dialog-status" role="status">
                        <CircularProgress size={24} />
                    </div>
                )}
                {encounters?.length === 0 && !error && (
                    <p className="encounter-dialog-text">
                        No saved encounters yet. Set up monsters on a board, then choose <strong>Save encounter</strong> in
                        the session menu to keep them for another night.
                    </p>
                )}
                {!!encounters?.length && (
                    <ul className="encounter-list">
                        {encounters.map((encounter) => (
                            <li key={encounter.id} className="encounter-item">
                                <span className="encounter-text">
                                    <span className="encounter-name">{encounter.name}</span>
                                    <span className="encounter-meta">
                                        {monsterCount(encounter.monster_count)} · saved {timeAgo(Date.parse(encounter.updated_at))}
                                    </span>
                                </span>
                                {confirmingDelete === encounter.id ? (
                                    <span className="encounter-actions">
                                        <Button size="small" color="inherit" onClick={() => setConfirmingDelete(null)} disabled={busy}>
                                            Keep
                                        </Button>
                                        <Button size="small" variant="contained" color="error" onClick={() => remove(encounter)} disabled={busy}>
                                            Delete
                                        </Button>
                                    </span>
                                ) : (
                                    <span className="encounter-actions">
                                        <Button size="small" variant="contained" onClick={() => load(encounter)} disabled={busy}>
                                            Load
                                        </Button>
                                        <Tooltip title="Delete encounter">
                                            <IconButton
                                                size="small"
                                                aria-label={`Delete ${encounter.name}`}
                                                onClick={() => setConfirmingDelete(encounter.id)}
                                                disabled={busy}
                                            >
                                                <DeleteOutlineRounded fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2.5 }}>
                <Button color="inherit" onClick={onClose} disabled={busy}>Close</Button>
            </DialogActions>
        </Dialog>
    );
}
