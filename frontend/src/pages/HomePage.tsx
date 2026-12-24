import { useNavigate } from 'react-router-dom';
import TopBar from '../components/TopBar';
import StartSessionCard from '../components/StartSessionCard';
import RecentSessions from '../components/RecentSessions';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import { errorMessage, request } from '../utils/socketRequest';
import '../styles/HomePage.css';

/** Accepts a bare session code or a pasted link like http://host/session/ab12cd34. */
function sessionCodeFrom(input: string): string {
    const trimmed = input.trim();
    const fromLink = trimmed.match(/\/session\/([^/?#]+)/);
    return (fromLink ? fromLink[1] : trimmed).toLowerCase();
}

function HomePage() {
    const { socket } = useSocket();
    const showSnackbar = useSnackbar();
    const navigate = useNavigate();

    // The session page joins (and sends us back here with an error if the code is wrong).
    function handleJoin(codeOrLink: string) {
        const code = sessionCodeFrom(codeOrLink);
        if (code) navigate(`/session/${code}`);
    }

    async function handleCreate(title: string) {
        if (!socket) return;
        try {
            const { session } = await request(socket, 'create_session', { title });
            navigate(`/session/${session.id}`);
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
                            Create a session, send your players the link, and place monsters on a board
                            everyone sees live.
                        </p>
                    </div>
                    <StartSessionCard onCreate={handleCreate} onJoin={handleJoin} />
                    <RecentSessions />
                </div>
            </main>
        </div>
    );
}

export default HomePage;
