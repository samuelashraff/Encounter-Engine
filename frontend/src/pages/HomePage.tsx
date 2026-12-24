import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Modal, Backdrop } from '@mui/material';
import TopBar from '../components/TopBar';
import SessionSignUpForm from '../components/SessionSignUpForm';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import { errorMessage, request } from '../utils/socketRequest';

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

    const [inputSessionId, setInputSessionId] = useState('');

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
            showSnackbar(errorMessage(error), 'error');
        }
    }

    return (
        <div className='app-root'>
            <TopBar>
                <span className="topbar-wordmark">Encounter Engine</span>
            </TopBar>
            <Modal
                open={true}
                closeAfterTransition
                slots={{ backdrop: Backdrop }}
                slotProps={{
                    backdrop: {
                        timeout: 500,
                        sx: { backgroundColor: 'rgba(0, 0, 0, 0.7)' }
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
        </div>
    );
}

export default HomePage;
