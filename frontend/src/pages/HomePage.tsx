import { useNavigate } from 'react-router-dom';
import TopBar from '../components/TopBar';
import StartSessionCard from '../components/StartSessionCard';
import RecentSessions from '../components/RecentSessions';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import { request } from '../utils/socketRequest';
import { errorMessage } from '../utils/errors';
import { sessionCodeFrom } from '../utils/sessionLinks';
import '../styles/HomePage.css';

function HomePage() {
    const { socket } = useSocket();
    const showSnackbar = useSnackbar();
    const navigate = useNavigate();

    // The session page joins (and explains if the code is wrong or the session has expired).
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
                            Create a session, share its code with your players, and place monsters on a
                            board everyone sees live.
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
