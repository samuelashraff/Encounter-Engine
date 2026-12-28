import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Divider, Paper, TextField, Typography } from '@mui/material';
import { useAuth } from '../context/useAuth';

interface StartSessionCardProps {
    /** Resolves once the new session exists (or creating it failed). */
    onCreate: (title: string) => Promise<void>;
    /** Called with whatever was typed: normally a session code (a pasted link also works). */
    onJoin: (codeOrLink: string) => void;
}

/**
 * Creating a session comes first (it's what a DM does here, and it needs an account); joining
 * by code is secondary, and open to guests.
 */
export default function StartSessionCard({ onCreate, onJoin }: StartSessionCardProps) {
    const { user, loading } = useAuth();
    const [title, setTitle] = useState('');
    const [code, setCode] = useState('');
    const [creating, setCreating] = useState(false);

    async function handleCreate(e: FormEvent) {
        e.preventDefault();
        setCreating(true);
        try {
            await onCreate(title.trim());
        } finally {
            setCreating(false);
        }
    }

    function handleJoin(e: FormEvent) {
        e.preventDefault();
        if (code.trim()) onJoin(code);
    }

    return (
        <Paper variant="outlined" component="section" aria-label="Create or join a session" sx={{ p: 3 }}>
            {user && (
                <form onSubmit={handleCreate}>
                    <TextField
                        label="Session name"
                        placeholder="e.g. Goblin Ambush"
                        fullWidth
                        required
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        slotProps={{ htmlInput: { maxLength: 60 } }} // the server's limit
                    />
                    <Button type="submit" variant="contained" size="large" fullWidth disabled={creating} sx={{ mt: 1.5 }}>
                        {creating ? 'Creating…' : 'Create session'}
                    </Button>
                </form>
            )}
            {!user && !loading && (
                <div className="home-create-login">
                    <Typography component="p" variant="body2" sx={{ fontWeight: 600 }}>Running the game?</Typography>
                    <p className="home-create-login-text">
                        Log in to create a session. Only the DM needs an account.
                    </p>
                    <div className="home-create-login-actions">
                        <Button component={Link} to="/login" variant="contained" size="large">Log in</Button>
                        <Button component={Link} to="/signup" variant="outlined" color="inherit" size="large" sx={{ borderColor: 'divider' }}>
                            Create account
                        </Button>
                    </div>
                </div>
            )}

            <Divider sx={{ my: 3, color: 'text.secondary', fontSize: '0.75rem' }}>or</Divider>

            <form onSubmit={handleJoin}>
                <Typography component="p" variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
                    Joining a session?
                </Typography>
                <div className="home-join-row">
                    <TextField
                        label="Session code"
                        placeholder="e.g. 12b7bff2"
                        fullWidth
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                    />
                    <Button type="submit" variant="outlined" color="inherit" sx={{ px: 3, flexShrink: 0, borderColor: 'divider' }}>
                        Join
                    </Button>
                </div>
            </form>
        </Paper>
    );
}
