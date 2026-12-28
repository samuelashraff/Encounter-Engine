import { Link } from 'react-router-dom';
import { Button } from '@mui/material';
import TopBar from './TopBar';
import '../styles/SessionUnavailable.css';

interface SessionUnavailableProps {
    sessionCode: string;
    /** 'not-found': no such session (wrong code or expired). 'failed': joining went wrong. */
    reason: 'not-found' | 'failed';
    /** What went wrong, for 'failed'. */
    message?: string;
    onRetry: () => void;
}

/** Shown instead of the board when the session can't be joined. */
export default function SessionUnavailable({ sessionCode, reason, message, onRetry }: SessionUnavailableProps) {
    return (
        <div className="app-root">
            <TopBar />
            <main className="session-unavailable">
                <div className="session-unavailable-card">
                    {reason === 'not-found' ? (
                        <>
                            <h1 className="session-unavailable-title">Session not found</h1>
                            <p className="session-unavailable-text">
                                There's no active session with the code “{sessionCode}”. Check it for typos.
                                Sessions also expire when nobody has used them for a while.
                            </p>
                        </>
                    ) : (
                        <>
                            <h1 className="session-unavailable-title">Couldn't join the session</h1>
                            <p className="session-unavailable-text">{message}</p>
                        </>
                    )}
                    <div className="session-unavailable-actions">
                        {reason === 'failed' && (
                            <Button variant="contained" onClick={onRetry}>Try again</Button>
                        )}
                        <Button
                            component={Link}
                            to="/"
                            variant={reason === 'failed' ? 'outlined' : 'contained'}
                            color={reason === 'failed' ? 'inherit' : 'primary'}
                            sx={reason === 'failed' ? { borderColor: 'divider' } : undefined}
                        >
                            Back to home
                        </Button>
                    </div>
                </div>
            </main>
        </div>
    );
}
