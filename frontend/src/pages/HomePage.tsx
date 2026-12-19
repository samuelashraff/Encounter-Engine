import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Box, Modal, Backdrop } from '@mui/material';
import Header from '../components/Header';
import SessionSignUpForm from '../components/SessionSignUpForm';
import { useSocket } from '../context/useSocket';
import type { AlertColor } from '@mui/material/Alert';
import SessionSnackbar from '../components/SessionSnackbar';
import type { HomeNotice } from '../types/navigation';
import { errorMessage, request } from '../utils/socketRequest';

/** Accepts a bare session code or a pasted link like http://host/session/ab12cd34. */
function sessionCodeFrom(input: string): string {
    const trimmed = input.trim();
    const fromLink = trimmed.match(/\/session\/([^/?#]+)/);
    return (fromLink ? fromLink[1] : trimmed).toLowerCase();
}

function HomePage() {
    const { socket } = useSocket();
    const navigate = useNavigate();
    const location = useLocation();
    // Set when another page sends us here with a message (e.g. after leaving a session).
    const notice = location.state as HomeNotice | null;

    const [inputSessionId, setInputSessionId] = useState('');
    const [snackbarOpen, setSnackbarOpen] = useState(notice !== null);
    const [snackbarMessage, setSnackbarMessage] = useState(notice?.message ?? '');
    const [snackbarSeverity, setSnackbarSeverity] = useState<AlertColor>(notice?.severity ?? 'success');

    // Clear the notice from history so refreshing the page doesn't show it again.
    useEffect(() => {
        if (location.state) navigate('.', { replace: true, state: null });
    }, [location.state, navigate]);

    function updateSnackbar(message: string, severity: AlertColor, snackBarOpen: boolean): void {
        setSnackbarMessage(message);
        setSnackbarSeverity(severity);
        setSnackbarOpen(snackBarOpen);
    }

    // The session page joins (and sends us back here with an error if the code is wrong).
    function handleJoinSession(e: FormEvent) {
        e.preventDefault();
        const code = sessionCodeFrom(inputSessionId);
        if (code) navigate(`/session/${code}`);
    }

    async function handleCreateSession(title: string) {
        if (!socket) return;
        try {
            const { session } = await request(socket, 'create_session', { title });
            navigate(`/session/${session.id}`);
        } catch (error) {
            updateSnackbar(errorMessage(error), 'error', true);
        }
    }

    return (
        <div className='app-root'>
            <Header showLeaveButton={false} />
            <Modal
                open={true}
                closeAfterTransition
                slots={{ backdrop: Backdrop }}
                slotProps={{
                    backdrop: {
                        timeout: 500,
                        sx: { backgroundColor: '#000000b3' }
                    }
                }}
            >
                <Box
                    display="flex"
                    justifyContent="center"
                    alignItems="center"
                    height="100%"
                >
                    <SessionSignUpForm
                        inputSessionId={inputSessionId}
                        setInputSessionId={setInputSessionId}
                        handleJoinSession={handleJoinSession}
                        handleCreateSession={handleCreateSession}
                    />
                </Box>
            </Modal>

            <SessionSnackbar
                open={snackbarOpen}
                message={snackbarMessage}
                severity={snackbarSeverity}
                onClose={() => setSnackbarOpen(false)}
            />
        </div>
    );
}

export default HomePage;
