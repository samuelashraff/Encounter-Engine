import { BACKEND_URL } from '../config';
import type { ErrorPayload } from '../types/events';
import { ServerException } from './errors';

/**
 * Call one of the backend's HTTP endpoints (the account ones, in backend/auth_routes.py),
 * sending the login cookie. Resolves with the JSON body; if the server refuses, throws a
 * ServerException with its error code, just like socket requests (utils/socketRequest.ts).
 */
export async function apiRequest<T>(path: string, options: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<T> {
    const hasBody = options.body !== undefined;
    const response = await fetch(`${BACKEND_URL}${path}`, {
        method: options.method ?? 'GET',
        credentials: 'include',
        headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
        body: hasBody ? JSON.stringify(options.body) : undefined,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const error = (data as { error?: ErrorPayload } | null)?.error;
        throw new ServerException(error?.code ?? 'internal_error', error?.detail);
    }
    return data as T;
}
