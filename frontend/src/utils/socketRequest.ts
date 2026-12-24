import type { AppSocket, ClientToServerEvents } from '../types/events';
import { ServerException } from './errors';

const ACK_TIMEOUT_MS = 5000;

type EventName = keyof ClientToServerEvents;
type Payload<E extends EventName> = Parameters<ClientToServerEvents[E]>[0];
type Reply<E extends EventName> = Parameters<Parameters<ClientToServerEvents[E]>[1]>[0];
type Success<E extends EventName> = Extract<Reply<E>, { ok: true }>;

/**
 * Send an event and wait for the server's acknowledgement.
 * Resolves with the reply on success. If the server refuses, throws a ServerException carrying
 * its error code (turn it into words with errorMessage from ./errors); if no reply arrives in
 * time, socket.io's timeout error.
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
    if (!reply.ok) {
        if (reply.error.detail) console.warn(`${event} failed: ${reply.error.code}: ${reply.error.detail}`);
        throw new ServerException(reply.error.code, reply.error.detail);
    }
    return reply as Success<E>;
}
