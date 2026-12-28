import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Alert, Button, Paper, TextField } from '@mui/material';
import TopBar from '../components/TopBar';
import { useAuth } from '../context/useAuth';
import { errorMessage } from '../utils/errors';
import '../styles/AuthPage.css';

/** The password rule (backend/auth.py has the final say): at least 8 characters, a number. */
const meetsPasswordRule = (password: string) => password.length >= 8 && /\d/.test(password);

/**
 * Log in or create an account. Only DMs need one: players join with a session code. Once
 * logged in, goes back to where you came from (e.g. the session whose DM you want to be).
 */
export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
    const { user, logIn, signUp } = useAuth();
    const location = useLocation();
    const from = (location.state as { from?: string } | null)?.from ?? '/';

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [displayName, setDisplayName] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Logged in (just now, or already): back to where they were.
    if (user) return <Navigate to={from} replace />;

    const signingUp = mode === 'signup';
    const canSubmit = !submitting && email.trim() !== '' && password !== ''
        && (!signingUp || (displayName.trim() !== '' && meetsPasswordRule(password)));

    async function handleSubmit(e: FormEvent) {
        e.preventDefault();
        if (!canSubmit) return;
        setSubmitting(true);
        setError(null);
        try {
            if (signingUp) {
                await signUp(email.trim(), password, displayName.trim());
            } else {
                await logIn(email.trim(), password);
            }
        } catch (err) {
            setError(errorMessage(err));
            setSubmitting(false);
        }
    }

    return (
        <div className="app-root">
            <TopBar>
                <span className="topbar-wordmark">Encounter Engine</span>
            </TopBar>
            <main className="auth-main">
                <div className="auth-column">
                    <div className="auth-intro">
                        <h1 className="auth-title">{signingUp ? 'Create an account' : 'Log in'}</h1>
                        <p className="auth-text">
                            Only the DM needs an account, to create sessions and run them. Players just join
                            with a session code.
                        </p>
                    </div>
                    <Paper variant="outlined" component="form" onSubmit={handleSubmit} sx={{ p: 3 }} className="auth-card">
                        {signingUp && (
                            <TextField
                                label="Your name"
                                placeholder="e.g. Mira"
                                value={displayName}
                                onChange={(e) => setDisplayName(e.target.value)}
                                autoComplete="nickname"
                                slotProps={{ htmlInput: { maxLength: 50 } }}
                                autoFocus
                            />
                        )}
                        <TextField
                            label="Email"
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            autoComplete="email"
                            autoFocus={!signingUp}
                        />
                        <TextField
                            label="Password"
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            autoComplete={signingUp ? 'new-password' : 'current-password'}
                            error={signingUp && password !== '' && !meetsPasswordRule(password)}
                            helperText={signingUp ? 'At least 8 characters, including a number.' : ' '}
                            slotProps={{ htmlInput: { maxLength: 200 } }}
                        />
                        {error && <Alert severity="error">{error}</Alert>}
                        <Button type="submit" variant="contained" size="large" disabled={!canSubmit}>
                            {submitting ? 'One moment…' : signingUp ? 'Create account' : 'Log in'}
                        </Button>
                    </Paper>
                    <p className="auth-switch">
                        {signingUp ? 'Already have an account? ' : 'No account yet? '}
                        <Link to={signingUp ? '/login' : '/signup'} state={{ from }} replace>
                            {signingUp ? 'Log in' : 'Create one'}
                        </Link>
                    </p>
                </div>
            </main>
        </div>
    );
}
