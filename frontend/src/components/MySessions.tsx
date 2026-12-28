import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Tooltip } from '@mui/material';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import type { OwnedSession } from '../types/events';
import { errorMessage } from '../utils/errors';
import { timeAgo } from '../utils/timeAgo';

interface MySessionsProps {
    sessions: OwnedSession[];
    /** Rejects with the server's error, which the confirmation dialog shows. */
    onDelete: (session: OwnedSession) => Promise<void>;
}

/**
 * The sessions you created (they're kept until you delete them), most recently active first,
 * for getting back to your games. Hidden when there are none.
 */
export default function MySessions({ sessions, onDelete }: MySessionsProps) {
    const [confirming, setConfirming] = useState<OwnedSession | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    if (sessions.length === 0) return null;

    function close() {
        if (deleting) return;
        setConfirming(null);
        setError(null);
    }

    async function handleDelete() {
        if (!confirming) return;
        setDeleting(true);
        setError(null);
        try {
            await onDelete(confirming);
            setConfirming(null);
        } catch (err) {
            setError(errorMessage(err));
        } finally {
            setDeleting(false);
        }
    }

    return (
        <section className="home-recent" aria-labelledby="home-mine-heading">
            <h2 id="home-mine-heading" className="home-recent-heading">My sessions</h2>
            <ul className="home-recent-list">
                {sessions.map((session) => (
                    <li key={session.code} className="home-mine-item">
                        <Link to={`/session/${session.code}`} className="home-recent-link">
                            <span className="home-recent-text">
                                <span className="home-recent-title">{session.title}</span>
                                <span className="home-recent-meta">
                                    {session.code} · active {timeAgo(Date.parse(session.updated_at))}
                                    {session.online > 0 && ` · ${session.online} here now`}
                                </span>
                            </span>
                        </Link>
                        <Tooltip title="Delete session">
                            <IconButton aria-label={`Delete ${session.title}`} onClick={() => setConfirming(session)}>
                                <DeleteOutlineRounded fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    </li>
                ))}
            </ul>

            <Dialog open={!!confirming} onClose={close} maxWidth="xs" fullWidth aria-labelledby="delete-session-title">
                <DialogTitle id="delete-session-title">Delete “{confirming?.title}”?</DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <p className="home-dialog-text">
                        Its board, monsters and players go for good. Anyone in it now is sent back to the
                        home page. Encounters you saved from it stay in your account.
                    </p>
                    {error && <Alert severity="error">{error}</Alert>}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2.5 }}>
                    <Button color="inherit" onClick={close} disabled={deleting}>Cancel</Button>
                    <Button variant="contained" color="error" onClick={handleDelete} disabled={deleting}>
                        {deleting ? 'Deleting…' : 'Delete session'}
                    </Button>
                </DialogActions>
            </Dialog>
        </section>
    );
}
