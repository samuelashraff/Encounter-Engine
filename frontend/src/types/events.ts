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

/** A token's hit points, for those allowed to see them. */
export interface HitPoints {
    current: number;
    max: number;
}

/** All players learn about a monster's HP: whether it's down (at 0). */
export interface HiddenHitPoints {
    down: boolean;
}

/** x/y are in grid squares, within the token's zone, and mark the token's centre. */
interface TokenBase {
    id: string;
    x: number;
    y: number;
    zone: Zone;
    /**
     * The DM gets every token's HitPoints; players get players' HitPoints but only
     * HiddenHitPoints for monsters (the server decides). null: no HP set yet.
     */
    hp: HitPoints | HiddenHitPoints | null;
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
/**
 * Why the server refused a request. Must match the codes in backend/exceptions.py; the wording for
 * each is in utils/errors.ts.
 */
export type ErrorCode =
    | 'invalid_request'
    | 'session_not_found' | 'session_expired' | 'not_in_session'
    | 'dm_taken' | 'name_required' | 'hp_required'
    | 'no_role' | 'only_dm_adds_monsters' | 'only_dm_moves_monsters' | 'own_token_only'
    | 'only_dm_removes_tokens' | 'only_dm_edits_monster_hp' | 'own_hp_only'
    | 'hp_out_of_range' | 'hp_not_set'
    | 'off_board' | 'space_taken' | 'starting_area_players_only' | 'token_not_found'
    | 'unknown_monster' | 'catalog_loading'
    | 'login_required' | 'email_taken' | 'invalid_credentials' | 'weak_password' | 'too_many_attempts'
    | 'internal_error';

/** `detail` is extra information for developers (e.g. which field was invalid), not for users. */
export interface ErrorPayload {
    code: ErrorCode;
    detail?: string;
}

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: ErrorPayload };

export interface SessionState extends PlayersState {
    session: SessionInfo;
    tokens: Token[];
    /** This browser's role, or null until it chooses one. */
    you: Member | null;
}

export type ChooseRolePayload =
    | { role: 'dm' }
    | { role: 'player'; name: string; max_hp: number; current_hp: number };

export interface ClientToServerEvents {
    create_session: (payload: { title: string }, ack: (res: Ack<{ session: SessionInfo }>) => void) => void;
    join_session: (payload: { session_id: string }, ack: (res: Ack<SessionState>) => void) => void;
    leave_session: (payload: Record<string, never>, ack: (res: Ack) => void) => void;
    add_token: (payload: { monster_index: string; x: number; y: number }, ack: (res: Ack<{ token: Token }>) => void) => void;
    move_token: (payload: { token_id: string; x: number; y: number; zone: Zone }, ack: (res: Ack) => void) => void;
    remove_token: (payload: { token_id: string }, ack: (res: Ack) => void) => void;
    choose_role: (payload: ChooseRolePayload, ack: (res: Ack<{ you: Member }>) => void) => void;
    /** Damage (negative delta) or heal; HP stays between 0 and max. */
    change_hp: (payload: { token_id: string; delta: number }, ack: (res: Ack<{ hp: HitPoints }>) => void) => void;
    set_hp: (payload: { token_id: string; current: number; max: number }, ack: (res: Ack<{ hp: HitPoints }>) => void) => void;
}

export interface ServerToClientEvents {
    token_added: (token: Token) => void;
    token_moved: (payload: { token_id: string; x: number; y: number; zone: Zone }) => void;
    token_removed: (payload: { token_id: string }) => void;
    hp_changed: (payload: { token_id: string; hp: HitPoints | HiddenHitPoints }) => void;
    players_changed: (payload: PlayersState) => void;
}

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
