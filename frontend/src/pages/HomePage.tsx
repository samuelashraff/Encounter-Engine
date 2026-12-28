import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import TopBar from '../components/TopBar';
import StartSessionCard from '../components/StartSessionCard';
import MySessions from '../components/MySessions';
import RecentSessions from '../components/RecentSessions';
import { useAuth } from '../context/useAuth';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import type { OwnedSession } from '../types/events';
import { request } from '../utils/socketRequest';
import { errorMessage } from '../utils/errors';
import { forgetSession } from '../utils/recentSessions';
import { sessionCodeFrom } from '../utils/sessionLinks';
import '../styles/HomePage.css';

function HomePage() {
    const { user } = useAuth();
    const { socket, connected } = useSocket();
    const showSnackbar = useSnackbar();
    const navigate = useNavigate();

    // Logged in: your sessions, from the server (null until they arrive). Kept with whose they
    // are, so another account's list never shows after logging in as someone else.
    const [mine, setMine] = useState<{ userId: string; sessions: OwnedSession[] } | null>(null);
    const mySessions = user && mine?.userId === user.id ? mine.sessions : null;
    const [deletedCodes, setDeletedCodes] = useState<ReadonlySet<string>>(new Set());

    useEffect(() => {
        if (!socket || !connected || !user) return;
        let active = true;
        request(socket, 'list_my_sessions', {})
            .then(({ sessions }) => {
                if (active) setMine({ userId: user.id, sessions });
            })
            .catch(() => {
                // Only a convenience: the code still gets you in.
            });
        return () => {
            active = false;
        };
    }, [socket, connected, user]);

    // "Recent sessions" leaves out your own (listed above it) and any you just deleted.
    const notRecent = useMemo(
        () => new Set([...(mySessions ?? []).map((s) => s.code), ...deletedCodes]),
        [mySessions, deletedCodes],
    );

    async function handleDelete(session: OwnedSession) {
        if (!socket || !user) return;
        await request(socket, 'delete_session', { code: session.code });
        setMine((prev) => prev && { ...prev, sessions: prev.sessions.filter((s) => s.code !== session.code) });
        setDeletedCodes((prev) => new Set([...prev, session.code]));
        forgetSession(session.code);
        showSnackbar(`Deleted “${session.title}”`);
    }

    // The session page joins (and explains if the code is wrong or the session has expired).
    function handleJoin(codeOrLink: string) {
        const code = sessionCodeFrom(codeOrLink);
        if (code) navigate(`/session/${code}`);
    }

    async function handleCreate(title: string) {
        if (!socket) return;
        try {
            const { session } = await request(socket, 'create_session', { title });
            navigate(`/session/${session.code}`);
        } catch (error) {
            showSnackbar(errorMessage(error), 'error');
        }
    }

    return (
        <div className="app-root">
            <TopBar>
                <span className="topbar-wordmark">Encounter Engine</span>
            </TopBar>
            <main className="home-main">
                <div className="home-column">
                    <div className="home-intro">
                        <h1 className="home-title">A shared battle map for your table</h1>
                        <p className="home-tagline">
                            Create a session, share its code with your players, and place monsters on a
                            board everyone sees live.
                        </p>
                    </div>
                    <StartSessionCard onCreate={handleCreate} onJoin={handleJoin} />
                    {mySessions && <MySessions sessions={mySessions} onDelete={handleDelete} />}
                    {/* Logged in, wait for your own list first, so it doesn't jump from one list to the other. */}
                    {(!user || mySessions) && <RecentSessions exclude={notRecent} />}
                </div>
            </main>
        </div>
    );
}

export default HomePage;
