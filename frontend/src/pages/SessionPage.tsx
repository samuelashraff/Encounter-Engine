import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import Header from '../components/Header';
import BoardArea from '../components/BoardArea';
import { useSocket } from '../context/useSocket';
import type { AlertColor } from '@mui/material/Alert';
import SessionSnackbar from '../components/SessionSnackbar';
import type { BoardSize, ServerToClientEvents, Token } from '../types/events';
import type { HomeNotice } from '../types/navigation';
import { errorMessage, request } from '../utils/socketRequest';

/** Keep a position on the board (in grid squares); the server rejects anything off it. */
function clampToBoard(board: BoardSize, x: number, y: number) {
    return {
        x: Math.min(board.cols, Math.max(0, x)),
        y: Math.min(board.rows, Math.max(0, y)),
    };
}

function SessionPage() {
    const { sessionId } = useParams<{ sessionId: string }>();
    const navigate = useNavigate();
    const { socket } = useSocket();

    // The board's size in grid squares (known once we've joined) and the tokens on it
    const [board, setBoard] = useState<BoardSize | null>(null);
    const [tokens, setTokens] = useState<Token[]>([]);

    // Session states
    const [sessionTitle, setSessionTitle] = useState("");
    const [numPlayers, setNumPlayers] = useState<number | undefined>(undefined);

    // SnackBar states
    const [snackbarOpen, setSnackbarOpen] = useState(false);
    const [snackbarMessage, setSnackbarMessage] = useState('');
    const [snackbarSeverity, setSnackbarSeverity] = useState<AlertColor>('success');

    function updateSnackbar(message: string, severity: AlertColor, snackBarOpen: boolean): void {
        setSnackbarMessage(message);
        setSnackbarSeverity(severity);
        setSnackbarOpen(snackBarOpen);
    }

    function showError(error: unknown) {
        updateSnackbar(errorMessage(error), 'error', true);
    }

    // Websocket useEffect: join the session and keep the board in sync with other players
    useEffect(() => {
        if (!socket || !sessionId) return;
        let active = true;

        const onTokenAdded: ServerToClientEvents['token_added'] = (token) => {
            setTokens(prev => prev.some(t => t.id === token.id) ? prev : [...prev, token]);
        };
        const onTokenMoved: ServerToClientEvents['token_moved'] = ({ token_id, x, y }) => {
            setTokens(prev => prev.map(t => t.id === token_id ? { ...t, x, y } : t));
        };
        const onTokenRemoved: ServerToClientEvents['token_removed'] = ({ token_id }) => {
            setTokens(prev => prev.filter(t => t.id !== token_id));
        };
        const onPlayersChanged: ServerToClientEvents['players_changed'] = ({ num_players }) => {
            setNumPlayers(num_players);
        };

        // Join and load the current board. Also runs after a reconnect (e.g. the backend restarted).
        const join = async () => {
            try {
                const state = await request(socket, 'join_session', { session_id: sessionId });
                if (!active) return;
                setSessionTitle(state.session.title);
                setBoard({ cols: state.session.cols, rows: state.session.rows });
                setTokens(state.tokens);
                setNumPlayers(state.num_players);
                updateSnackbar('Joined session successfully!', 'success', true);
            } catch (error) {
                if (!active) return;
                const notice: HomeNotice = { message: errorMessage(error), severity: 'error' };
                navigate('/', { state: notice });
            }
        };

        socket.on('token_added', onTokenAdded);
        socket.on('token_moved', onTokenMoved);
        socket.on('token_removed', onTokenRemoved);
        socket.on('players_changed', onPlayersChanged);
        socket.on('connect', join);
        if (socket.connected) join(); // otherwise the 'connect' handler joins

        return () => {
            active = false;
            socket.off('token_added', onTokenAdded);
            socket.off('token_moved', onTokenMoved);
            socket.off('token_removed', onTokenRemoved);
            socket.off('players_changed', onPlayersChanged);
            socket.off('connect', join);
        };
    }, [socket, sessionId, navigate]);

    // The server creates the token and broadcasts token_added to everyone, including us.
    async function addToken(monsterIndex: string, x: number, y: number) {
        if (!socket || !board) return;
        try {
            await request(socket, 'add_token', { monster_index: monsterIndex, ...clampToBoard(board, x, y) });
        } catch (error) {
            showError(error);
        }
    }

    async function moveToken(id: string, x: number, y: number) {
        if (!socket || !board) return;
        const position = clampToBoard(board, x, y);
        setTokens(prev => prev.map(t => t.id === id ? { ...t, ...position } : t));
        try {
            await request(socket, 'move_token', { token_id: id, ...position });
        } catch (error) {
            showError(error);
        }
    }

    async function removeToken(id: string) {
        if (!socket) return;
        setTokens(prev => prev.filter(t => t.id !== id));
        try {
            await request(socket, 'remove_token', { token_id: id });
            updateSnackbar('Monster removed.', 'success', true);
        } catch (error) {
            showError(error);
        }
    }

    async function handleLeaveSession() {
        if (socket) {
            try {
                await request(socket, 'leave_session', {});
            } catch {
                // Leave the page regardless; the server also drops us when the socket disconnects.
            }
        }
        const notice: HomeNotice = { message: 'You have left the session.', severity: 'success' };
        navigate('/', { state: notice });
    }

    return (
        <div className='app-root'>
            <Header
                onLeaveSession={handleLeaveSession}
                showLeaveButton={true}
            />
            <BoardArea
                board={board}
                tokens={tokens}
                onAddToken={addToken}
                onMoveToken={moveToken}
                onRemoveToken={removeToken}
                sessionId={sessionId}
                sessionTitle={sessionTitle}
                numPlayers={numPlayers}
            />

            <SessionSnackbar
                open={snackbarOpen}
                message={snackbarMessage}
                severity={snackbarSeverity}
                onClose={() => setSnackbarOpen(false)}
            />
        </div>
    );
}

export default SessionPage;
