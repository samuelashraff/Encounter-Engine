import type { Socket } from 'socket.io-client';
import type { Monster } from './monster';

// The client/server contract. Must match backend/handlers.py and backend/models.py.

/** Board size in grid squares. */
export interface BoardSize {
    cols: number;
    rows: number;
}

export interface SessionInfo extends BoardSize {
    id: string;
    title: string;
}

/** Something placed on the board. x/y are in grid squares and mark the token's centre. */
export interface Token {
    id: string;
    kind: 'monster';
    monster: Monster;
    x: number;
    y: number;
}

/** Every request is answered with an acknowledgement in this shape. */
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface SessionState {
    session: SessionInfo;
    tokens: Token[];
    num_players: number;
}

export interface ClientToServerEvents {
    create_session: (payload: { title: string }, ack: (res: Ack<{ session: SessionInfo }>) => void) => void;
    join_session: (payload: { session_id: string }, ack: (res: Ack<SessionState>) => void) => void;
    leave_session: (payload: Record<string, never>, ack: (res: Ack) => void) => void;
    add_token: (payload: { monster_index: string; x: number; y: number }, ack: (res: Ack<{ token: Token }>) => void) => void;
    move_token: (payload: { token_id: string; x: number; y: number }, ack: (res: Ack) => void) => void;
    remove_token: (payload: { token_id: string }, ack: (res: Ack) => void) => void;
}

export interface ServerToClientEvents {
    token_added: (token: Token) => void;
    token_moved: (payload: { token_id: string; x: number; y: number }) => void;
    token_removed: (payload: { token_id: string }) => void;
    players_changed: (payload: { num_players: number }) => void;
}

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
