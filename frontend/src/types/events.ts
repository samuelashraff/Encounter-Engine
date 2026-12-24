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

/** Where a token is: the combat board, or the starting area above it (see backend/board.py). */
export type Zone = 'board' | 'bench';

/** x/y are in grid squares, within the token's zone, and mark the token's centre. */
interface TokenBase {
    id: string;
    x: number;
    y: number;
    zone: Zone;
}

export interface MonsterToken extends TokenBase {
    kind: 'monster';
    monster: Monster;
}

/** A player's character. Created automatically when they join; `owner` is their member id. */
export interface PlayerToken extends TokenBase {
    kind: 'player';
    owner: string;
    name: string;
}

/** Something placed on the board (or waiting in the starting area). */
export type Token = MonsterToken | PlayerToken;

export type Role = 'dm' | 'player';

/** Someone who has chosen a role in the session. `id` is public (not their player id). */
export interface Member {
    id: string;
    role: Role;
    /** The character's name; null for the DM. */
    name: string | null;
}

/** A member as listed for everyone, with whether they're connected right now. */
export interface CastMember extends Member {
    online: boolean;
}

/** Who's in the session: the number of people connected, and the cast (DM first). */
export interface PlayersState {
    num_players: number;
    players: CastMember[];
}

/** Every request is answered with an acknowledgement in this shape. */
export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface SessionState extends PlayersState {
    session: SessionInfo;
    tokens: Token[];
    /** This browser's role, or null until it chooses one. */
    you: Member | null;
}

export type ChooseRolePayload = { role: 'dm' } | { role: 'player'; name: string };

export interface ClientToServerEvents {
    create_session: (payload: { title: string }, ack: (res: Ack<{ session: SessionInfo }>) => void) => void;
    join_session: (payload: { session_id: string }, ack: (res: Ack<SessionState>) => void) => void;
    leave_session: (payload: Record<string, never>, ack: (res: Ack) => void) => void;
    add_token: (payload: { monster_index: string; x: number; y: number }, ack: (res: Ack<{ token: Token }>) => void) => void;
    move_token: (payload: { token_id: string; x: number; y: number; zone: Zone }, ack: (res: Ack) => void) => void;
    remove_token: (payload: { token_id: string }, ack: (res: Ack) => void) => void;
    choose_role: (payload: ChooseRolePayload, ack: (res: Ack<{ you: Member }>) => void) => void;
}

export interface ServerToClientEvents {
    token_added: (token: Token) => void;
    token_moved: (payload: { token_id: string; x: number; y: number; zone: Zone }) => void;
    token_removed: (payload: { token_id: string }) => void;
    players_changed: (payload: PlayersState) => void;
}

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
