import type { Socket } from 'socket.io-client';
import type { Monster } from './monster';

// The client/server contract. Must match backend/handlers.py and the backend's models/ package.

/** Board size in grid squares. */
export interface BoardSize {
    cols: number;
    rows: number;
}

export interface SessionInfo extends BoardSize {
    /** What players type and share to join, and what's in the URL. (The server keeps the
     * session's actual id, a UUID, to itself.) */
    code: string;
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
    /** Numbered per kind ("Goblin 2"); null for monsters placed before numbers existed. */
    number: number | null;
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

/**
 * A combat (see backend/combat.py). While "rolling", everyone fills in their initiative; once
 * the DM begins it, it's "running": turns go round in `order`, and `round` counts up.
 */
export interface Combat {
    phase: 'rolling' | 'running';
    /** 0 while rolling, then 1, 2, ... */
    round: number;
    /** Whose turn it is: a token id (null while rolling, or if nobody can act). */
    turn: string | null;
    /** The ids of the tokens that have an initiative, in turn order. */
    order: string[];
    /** The ids of the tokens that don't have one yet. */
    unrolled: string[];
    /** Token id -> initiative. Players get only players' numbers, not monsters'. */
    initiative: Record<string, number>;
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
    | 'not_session_owner' | 'only_dm_encounters' | 'encounter_not_found' | 'nothing_to_save'
    | 'only_dm_runs_combat' | 'own_initiative_only' | 'not_your_turn' | 'no_combat' | 'combat_in_progress'
    | 'turns_not_started' | 'turn_changed' | 'no_one_can_act' | 'not_tied'
    | 'internal_error';

/** `detail` is extra information for developers (e.g. which field was invalid), not for users. */
export interface ErrorPayload {
    code: ErrorCode;
    detail?: string;
}

/** One of your sessions, for "My sessions" on the home page. */
export interface OwnedSession {
    code: string;
    title: string;
    /** ISO timestamps. updated_at moves with every change and visit. */
    created_at: string;
    updated_at: string;
    /** How many people are in it right now. */
    online: number;
}

/** A saved encounter (the monsters on a board, kept in your account), without its monsters. */
export interface EncounterSummary {
    id: string;
    name: string;
    monster_count: number;
    /** ISO timestamp of when it was last saved. */
    updated_at: string;
}

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: ErrorPayload };

export interface SessionState extends PlayersState {
    session: SessionInfo;
    tokens: Token[];
    /** The combat, or null if there's none. */
    combat: Combat | null;
    /** This browser's role, or null until it chooses one. */
    you: Member | null;
}

export type ChooseRolePayload =
    | { role: 'dm' }
    | { role: 'player'; name: string; max_hp: number; current_hp: number };

export interface ClientToServerEvents {
    create_session: (payload: { title: string }, ack: (res: Ack<{ session: SessionInfo }>) => void) => void;
    join_session: (payload: { code: string }, ack: (res: Ack<SessionState>) => void) => void;
    leave_session: (payload: Record<string, never>, ack: (res: Ack) => void) => void;
    add_token: (payload: { monster_index: string; x: number; y: number }, ack: (res: Ack<{ token: Token }>) => void) => void;
    move_token: (payload: { token_id: string; x: number; y: number; zone: Zone }, ack: (res: Ack) => void) => void;
    remove_token: (payload: { token_id: string }, ack: (res: Ack) => void) => void;
    choose_role: (payload: ChooseRolePayload, ack: (res: Ack<{ you: Member }>) => void) => void;
    /** Damage (negative delta) or heal; HP stays between 0 and max. */
    change_hp: (payload: { token_id: string; delta: number }, ack: (res: Ack<{ hp: HitPoints }>) => void) => void;
    set_hp: (payload: { token_id: string; current: number; max: number }, ack: (res: Ack<{ hp: HitPoints }>) => void) => void;
    /** Your sessions (logged in only), most recently active first. */
    list_my_sessions: (payload: Record<string, never>, ack: (res: Ack<{ sessions: OwnedSession[] }>) => void) => void;
    /** Only the session's owner may; everyone in it gets session_deleted. */
    delete_session: (payload: { code: string }, ack: (res: Ack) => void) => void;
    list_encounters: (payload: Record<string, never>, ack: (res: Ack<{ encounters: EncounterSummary[] }>) => void) => void;
    /** The DM saves the monsters on the board; a name already used replaces that encounter. */
    save_encounter: (payload: { name: string }, ack: (res: Ack<{ encounter: EncounterSummary; replaced: boolean }>) => void) => void;
    /** Replaces the monsters on the board. `skipped`: monsters whose space a player's token holds. */
    load_encounter: (payload: { encounter_id: string }, ack: (res: Ack<{ placed: number; skipped: number }>) => void) => void;
    delete_encounter: (payload: { encounter_id: string }, ack: (res: Ack) => void) => void;
    /** The DM starts combat: everyone joins it without an initiative. */
    start_combat: (payload: Record<string, never>, ack: (res: Ack) => void) => void;
    /** The final number, typed by hand (no modifiers added); null clears it. DM: anyone's; player: own. */
    set_initiative: (payload: { token_id: string; initiative: number | null }, ack: (res: Ack) => void) => void;
    /** The DM swaps a token with a neighbour that has the same initiative. */
    move_in_order: (payload: { token_id: string; direction: 'up' | 'down' }, ack: (res: Ack) => void) => void;
    begin_combat: (payload: Record<string, never>, ack: (res: Ack) => void) => void;
    /**
     * The DM moves to the next turn, or the player whose turn it is ends it. `from_token_id` is
     * whose turn you think it is, so two clicks at once only move it once (turn_changed).
     */
    next_turn: (payload: { from_token_id: string | null }, ack: (res: Ack) => void) => void;
    /** The DM goes back a turn. */
    previous_turn: (payload: { from_token_id: string | null }, ack: (res: Ack) => void) => void;
    end_combat: (payload: Record<string, never>, ack: (res: Ack) => void) => void;
}

export interface ServerToClientEvents {
    token_added: (token: Token) => void;
    token_moved: (payload: { token_id: string; x: number; y: number; zone: Zone }) => void;
    token_removed: (payload: { token_id: string }) => void;
    hp_changed: (payload: { token_id: string; hp: HitPoints | HiddenHitPoints }) => void;
    players_changed: (payload: PlayersState) => void;
    /** Its owner deleted the session you're in. */
    session_deleted: (payload: { code: string }) => void;
    /** The combat after any change, or null once it has ended. */
    combat_changed: (payload: { combat: Combat | null }) => void;
}

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;
