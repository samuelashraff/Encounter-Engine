import type { AppSocket, ClientToServerEvents } from '../types/events';

const ACK_TIMEOUT_MS = 5000;

type EventName = keyof ClientToServerEvents;
type Payload<E extends EventName> = Parameters<ClientToServerEvents[E]>[0];
type Reply<E extends EventName> = Parameters<Parameters<ClientToServerEvents[E]>[1]>[0];
type Success<E extends EventName> = Extract<Reply<E>, { ok: true }>;

/**
 * Send an event and wait for the server's acknowledgement.
 * Resolves with the reply on success; throws an Error with the server's message otherwise.
 */
export async function request<E extends EventName>(
    socket: AppSocket,
    event: E,
    payload: Payload<E>,
): Promise<Success<E>> {
    // socket.io's own generic types don't resolve through a generic event name, so narrow here.
    const timed = socket.timeout(ACK_TIMEOUT_MS) as unknown as {
        emitWithAck(event: E, payload: Payload<E>): Promise<Reply<E>>;
    };
    const reply = await timed.emitWithAck(event, payload);
    if (!reply.ok) throw new Error(reply.error);
    return reply as Success<E>;
}

export function errorMessage(error: unknown): string {
    if (error instanceof Error) {
        // socket.io's message when no acknowledgement arrives in time
        if (error.message === 'operation has timed out') {
            return 'The server did not respond. Check your connection and try again.';
        }
        return error.message;
    }
    return 'Something went wrong.';
}
