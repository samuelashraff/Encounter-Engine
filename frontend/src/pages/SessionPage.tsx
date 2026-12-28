import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CircularProgress } from '@mui/material';
import SessionHeader from '../components/SessionHeader';
import SessionUnavailable from '../components/SessionUnavailable';
import MonsterPanel from '../components/MonsterPanel';
import CombatGrid, { type CombatGridHandle } from '../components/CombatGrid';
import EmptyBoardHint from '../components/EmptyBoardHint';
import RoleDialog from '../components/RoleDialog';
import TokenPopup from '../components/TokenPopup';
import SaveEncounterDialog from '../components/SaveEncounterDialog';
import LoadEncounterDialog from '../components/LoadEncounterDialog';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import type { BoardSize, CastMember, ChooseRolePayload, Member, ServerToClientEvents, Token, Zone } from '../types/events';
import { request } from '../utils/socketRequest';
import { errorMessage, isServerError } from '../utils/errors';
import { forgetSession, rememberSession } from '../utils/recentSessions';
import { saveCharacterName } from '../utils/characterName';
import { isDm } from '../utils/permissions';
import '../styles/SessionPage.css';

type JoinState =
    | { status: 'joining' }
    | { status: 'joined' }
    | { status: 'not-found' }
    | { status: 'failed'; message: string };

/** Keep a position on the board (in grid squares); the server rejects anything off it. */
function clampToBoard(board: BoardSize, x: number, y: number) {
    return {
        x: Math.min(board.cols, Math.max(0, x)),
        y: Math.min(board.rows, Math.max(0, y)),
    };
}

function SessionPage() {
    const { sessionCode = '' } = useParams<{ sessionCode: string }>();
    const navigate = useNavigate();
    const { socket, connected } = useSocket();
    const showSnackbar = useSnackbar();

    const [joinState, setJoinState] = useState<JoinState>({ status: 'joining' });
    const [joinAttempt, setJoinAttempt] = useState(0); // bumped by "Try again"

    // The board's size in grid squares (known once we've joined) and the tokens on it
    const [board, setBoard] = useState<BoardSize | null>(null);
    const [tokens, setTokens] = useState<Token[]>([]);

    // Session states
    const [sessionTitle, setSessionTitle] = useState("");
    const [numPlayers, setNumPlayers] = useState<number | undefined>(undefined);
    // Who's who: this browser's role (null until chosen) and the whole cast, DM first.
    const [you, setYou] = useState<Member | null>(null);
    const [players, setPlayers] = useState<CastMember[]>([]);

    // Which player owns which token (by member id), and whose players aren't connected.
    const tokenByOwner = useMemo(
        () => new Map(tokens.flatMap(t => t.kind === 'player' ? [[t.owner, t.id] as const] : [])),
        [tokens],
    );
    const offlineOwners = useMemo(() => new Set(players.filter(p => !p.online).map(p => p.id)), [players]);
    const grid = useRef<CombatGridHandle>(null);

    // The token whose popup is open, and where on screen to show it.
    const [selected, setSelected] = useState<{ tokenId: string; anchor: { top: number; left: number } } | null>(null);
    const selectedToken = selected && tokens.find(t => t.id === selected.tokenId);
    const closePopup = useCallback(() => setSelected(null), []);

    // The DM's save / load encounter dialogs.
    const [encounterDialog, setEncounterDialog] = useState<'save' | 'load' | null>(null);
    const monstersOnBoard = tokens.filter(t => t.kind === 'monster').length;

    /** Pan the board to a member's token (from the cast list, or your own badge). */
    function findMember(memberId: string) {
        const tokenId = tokenByOwner.get(memberId);
        if (tokenId) grid.current?.focusToken(tokenId);
    }

    function showError(error: unknown) {
        showSnackbar(errorMessage(error), 'error');
    }

    // Websocket useEffect: join the session and keep the board in sync with other players
    useEffect(() => {
        if (!socket || !sessionCode) return;
        let active = true;
        let joined = false;

        const onTokenAdded: ServerToClientEvents['token_added'] = (token) => {
            setTokens(prev => prev.some(t => t.id === token.id) ? prev : [...prev, token]);
        };
        const onTokenMoved: ServerToClientEvents['token_moved'] = ({ token_id, x, y, zone }) => {
            setTokens(prev => prev.map(t => t.id === token_id ? { ...t, x, y, zone } : t));
        };
        const onTokenRemoved: ServerToClientEvents['token_removed'] = ({ token_id }) => {
            setTokens(prev => prev.filter(t => t.id !== token_id));
        };
        // The server sends each of us the HP we may see (players: only whether a monster is down).
        const onHpChanged: ServerToClientEvents['hp_changed'] = ({ token_id, hp }) => {
            setTokens(prev => prev.map(t => t.id === token_id ? { ...t, hp } : t));
        };
        const onPlayersChanged: ServerToClientEvents['players_changed'] = ({ num_players, players }) => {
            setNumPlayers(num_players);
            setPlayers(players);
        };
        // Its owner deleted it (e.g. from "My sessions"): nothing left here, so back to the start.
        const onSessionDeleted: ServerToClientEvents['session_deleted'] = () => {
            forgetSession(sessionCode);
            showSnackbar('This session was deleted by the DM who created it.', 'info');
            navigate('/', { replace: true });
        };

        // Join and load the current board. Also runs after a reconnect (e.g. the backend restarted).
        const join = async () => {
            try {
                const state = await request(socket, 'join_session', { code: sessionCode });
                if (!active) return;
                joined = true;
                setSessionTitle(state.session.title);
                setBoard({ cols: state.session.cols, rows: state.session.rows });
                setTokens(state.tokens);
                setNumPlayers(state.num_players);
                setPlayers(state.players);
                setYou(state.you);
                setJoinState({ status: 'joined' });
                rememberSession(state.session.code, state.session.title);
            } catch (error) {
                if (!active) return;
                const message = errorMessage(error);
                if (isServerError(error, 'session_not_found')) {
                    forgetSession(sessionCode);
                    setJoinState({ status: 'not-found' });
                } else if (joined) {
                    // A rejoin after a reconnect failed: keep showing the board; the next reconnect retries.
                    showSnackbar(message, 'error');
                } else {
                    setJoinState({ status: 'failed', message });
                }
            }
        };

        socket.on('token_added', onTokenAdded);
        socket.on('token_moved', onTokenMoved);
        socket.on('token_removed', onTokenRemoved);
        socket.on('hp_changed', onHpChanged);
        socket.on('players_changed', onPlayersChanged);
        socket.on('session_deleted', onSessionDeleted);
        socket.on('connect', join);
        if (socket.connected) join(); // otherwise the 'connect' handler joins

        return () => {
            active = false;
            socket.off('token_added', onTokenAdded);
            socket.off('token_moved', onTokenMoved);
            socket.off('token_removed', onTokenRemoved);
            socket.off('hp_changed', onHpChanged);
            socket.off('players_changed', onPlayersChanged);
            socket.off('session_deleted', onSessionDeleted);
            socket.off('connect', join);
            // However we leave the page (the Leave menu item, the logo, the back button), stop
            // counting as a player here. The server also drops us when the socket disconnects.
            request(socket, 'leave_session', {}).catch(() => {});
        };
    }, [socket, sessionCode, joinAttempt, showSnackbar, navigate]);

    // The server creates the token and broadcasts token_added to everyone, including us.
    async function addToken(monsterIndex: string, x: number, y: number) {
        if (!socket || !board) return;
        try {
            await request(socket, 'add_token', { monster_index: monsterIndex, ...clampToBoard(board, x, y) });
        } catch (error) {
            showError(error);
        }
    }

    async function moveToken(id: string, x: number, y: number, zone: Zone) {
        if (!socket || !board) return;
        const previous = tokens.find(t => t.id === id);
        const position = { ...(zone === 'board' ? clampToBoard(board, x, y) : { x, y }), zone };
        setTokens(prev => prev.map(t => t.id === id ? { ...t, ...position } : t));
        try {
            await request(socket, 'move_token', { token_id: id, ...position });
        } catch (error) {
            // Put it back where the server still has it (e.g. someone took that space first).
            if (previous) {
                const { x: oldX, y: oldY, zone: oldZone } = previous;
                setTokens(prev => prev.map(t => t.id === id ? { ...t, x: oldX, y: oldY, zone: oldZone } : t));
            }
            showError(error);
        }
    }

    async function removeToken(id: string) {
        if (!socket) return;
        setTokens(prev => prev.filter(t => t.id !== id));
        try {
            await request(socket, 'remove_token', { token_id: id });
        } catch (error) {
            showError(error);
        }
    }

    // HP changes wait for the server (it keeps HP between 0 and max) and throw its error, which
    // the popup shows. Everyone else hears about it through hp_changed.
    async function changeHp(tokenId: string, delta: number) {
        if (!socket) return;
        const { hp } = await request(socket, 'change_hp', { token_id: tokenId, delta });
        setTokens(prev => prev.map(t => t.id === tokenId ? { ...t, hp } : t));
    }

    async function setHp(tokenId: string, current: number, max: number) {
        if (!socket) return;
        const { hp } = await request(socket, 'set_hp', { token_id: tokenId, current, max });
        setTokens(prev => prev.map(t => t.id === tokenId ? { ...t, hp } : t));
    }

    // Throws with the server's message (e.g. someone else just took the DM role) for the dialog.
    async function chooseRole(choice: ChooseRolePayload) {
        if (!socket) return;
        const { you } = await request(socket, 'choose_role', choice);
        setYou(you);
        if (you.name) saveCharacterName(you.name);
    }

    if (joinState.status === 'not-found' || joinState.status === 'failed') {
        return (
            <SessionUnavailable
                sessionCode={sessionCode}
                reason={joinState.status}
                message={joinState.status === 'failed' ? joinState.message : undefined}
                onRetry={() => {
                    setJoinState({ status: 'joining' });
                    setJoinAttempt(n => n + 1);
                }}
            />
        );
    }

    return (
        <div className='app-root'>
            <SessionHeader
                sessionCode={sessionCode}
                title={sessionTitle}
                numPlayers={numPlayers}
                you={you}
                players={players}
                canFind={(memberId) => tokenByOwner.has(memberId)}
                onFind={findMember}
                // Leaving the page sends leave_session (see the effect's cleanup above).
                onLeave={() => navigate('/')}
                onSaveEncounter={isDm(you) ? () => setEncounterDialog('save') : undefined}
                onLoadEncounter={isDm(you) ? () => setEncounterDialog('load') : undefined}
            />
            <div className="session-body">
                {/* Monsters are the DM's to place, so only the DM gets the panel. */}
                {isDm(you) && <MonsterPanel />}
                <main className="session-board">
                    {board ? (
                        <CombatGrid
                            ref={grid}
                            board={board}
                            tokens={tokens}
                            you={you}
                            offlineOwners={offlineOwners}
                            onPlaceMonster={addToken}
                            onMoveToken={moveToken}
                            onRemoveToken={removeToken}
                            onSelectToken={(tokenId, anchor) => setSelected({ tokenId, anchor })}
                            onCameraMove={closePopup}
                        />
                    ) : (
                        <div className="session-board-status" role="status">
                            <CircularProgress size={28} />
                            <span>{connected ? 'Joining session…' : 'Connecting to the server…'}</span>
                        </div>
                    )}
                    {/* Player tokens waiting in the starting area don't count: the board itself is empty. */}
                    {board && !tokens.some(t => t.zone === 'board') && <EmptyBoardHint sessionCode={sessionCode} forDm={isDm(you)} />}
                </main>
            </div>
            {selected && selectedToken && (
                <TokenPopup
                    // A fresh popup (and form) per token.
                    key={selectedToken.id}
                    token={selectedToken}
                    anchor={selected.anchor}
                    you={you}
                    onChangeHp={(delta) => changeHp(selectedToken.id, delta)}
                    onSetHp={(current, max) => setHp(selectedToken.id, current, max)}
                    onClose={closePopup}
                />
            )}
            {encounterDialog === 'save' && (
                <SaveEncounterDialog
                    defaultName={sessionTitle}
                    monstersOnBoard={monstersOnBoard}
                    onClose={() => setEncounterDialog(null)}
                />
            )}
            {encounterDialog === 'load' && (
                <LoadEncounterDialog monstersOnBoard={monstersOnBoard} onClose={() => setEncounterDialog(null)} />
            )}
            <RoleDialog
                open={joinState.status === 'joined' && !you}
                dmTaken={players.some(p => p.role === 'dm')}
                onChoose={chooseRole}
            />
        </div>
    );
}

export default SessionPage;
