/**
 * Errors, and what to tell the user about them.
 *
 * The server reports a failed request with a stable error code (backend/exceptions.py); this file
 * turns each code into wording, so all user-facing error text lives in one place. TypeScript
 * makes sure every code in ErrorCode has a message, and a backend test checks that every code
 * the server can send appears here.
 */
import type { ErrorCode } from '../types/events';

export const ERROR_MESSAGES: Record<ErrorCode, string> = {
    invalid_request: "The server couldn't understand that request. Try reloading the page.",
    session_not_found: "There's no session with that code.",
    session_expired: 'This session no longer exists.',
    not_in_session: "You're not in a session. Join one first.",
    dm_taken: 'Someone else is already the DM.',
    name_required: "Enter your character's name.",
    hp_required: "Enter your character's max and current HP.",
    no_role: "Choose whether you're the DM or a player first.",
    only_dm_adds_monsters: 'Only the DM can add monsters.',
    only_dm_moves_monsters: 'Only the DM can move monsters.',
    own_token_only: 'You can only move your own token.',
    only_dm_removes_tokens: 'Only the DM can remove tokens.',
    only_dm_edits_monster_hp: "Only the DM can change a monster's HP.",
    own_hp_only: 'You can only change your own HP.',
    hp_out_of_range: "Current HP can't be more than max HP.",
    hp_not_set: "This token's HP hasn't been set yet.",
    off_board: 'That position is off the board.',
    space_taken: 'That space is already taken.',
    starting_area_players_only: 'Only player tokens can wait in the starting area.',
    token_not_found: 'That token no longer exists.',
    unknown_monster: "That monster isn't in the catalog.",
    catalog_loading: 'Monsters are still loading. Try again in a moment.',
    login_required: 'Log in to do that. Only the DM needs an account.',
    email_taken: 'That email already has an account. Try logging in.',
    invalid_credentials: "That email and password don't match.",
    weak_password: 'Use at least 8 characters, including a number.',
    too_many_attempts: 'Too many failed attempts. Wait a few minutes and try again.',
    not_session_owner: 'Only the DM who created this session can delete it.',
    only_dm_encounters: 'Only the DM can save or load encounters.',
    encounter_not_found: 'That encounter no longer exists.',
    nothing_to_save: "There are no monsters on the board to save yet.",
    only_dm_runs_combat: 'Only the DM can run combat.',
    own_initiative_only: 'You can only set your own initiative.',
    not_your_turn: "It's not your turn.",
    no_combat: "There's no combat going on.",
    combat_in_progress: 'Combat is already under way.',
    turns_not_started: 'Turns start once the DM begins combat.',
    turn_changed: 'The turn has already moved on.',
    no_one_can_act: 'Nobody in the turn order can take a turn. Fill in initiatives, or end combat.',
    not_tied: 'Only entries with the same initiative can swap places.',
    internal_error: 'Something went wrong on the server.',
};

/** A request the server refused: `code` says why; `detail` is for developers only. */
export class ServerException extends Error {
    readonly code: ErrorCode;
    readonly detail?: string;

    constructor(code: ErrorCode, detail?: string) {
        super(detail ? `${code}: ${detail}` : code);
        this.name = 'ServerException';
        this.code = code;
        this.detail = detail;
    }
}

/** Whether `error` is the server refusing a request with this code. */
export function isServerError(error: unknown, code: ErrorCode): boolean {
    return error instanceof ServerException && error.code === code;
}

/** What to tell the user about an error from a request (or anything else that went wrong). */
export function errorMessage(error: unknown): string {
    if (error instanceof ServerException) {
        // `??` in case a newer server sends a code this frontend doesn't know yet.
        return ERROR_MESSAGES[error.code] ?? ERROR_MESSAGES.internal_error;
    }
    // socket.io's message when no acknowledgement arrives in time
    if (error instanceof Error && error.message === 'operation has timed out') {
        return 'The server did not respond. Check your connection and try again.';
    }
    return 'Something went wrong.';
}
