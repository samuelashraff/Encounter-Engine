import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from '../types/auth';
import { apiRequest } from '../utils/api';
import { AuthContext, type AuthContextValue } from './useAuth';

/**
 * Who's logged in. Asks the backend once on load (the login cookie is HttpOnly, so only the
 * server can tell); signing up, logging in and out update it. Only DMs need an account.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let active = true;
        apiRequest<{ user: User | null }>('/auth/me')
            .then((reply) => {
                if (active) setUser(reply.user);
            })
            .catch(() => {
                // Backend unreachable: carry on as a guest.
            })
            .finally(() => {
                if (active) setLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    const value = useMemo<AuthContextValue>(() => ({
        user,
        loading,
        async signUp(email, password, displayName) {
            const reply = await apiRequest<{ user: User }>('/auth/signup', {
                method: 'POST', body: { email, password, display_name: displayName },
            });
            setUser(reply.user);
        },
        async logIn(email, password) {
            const reply = await apiRequest<{ user: User }>('/auth/login', { method: 'POST', body: { email, password } });
            setUser(reply.user);
        },
        async logOut() {
            await apiRequest('/auth/logout', { method: 'POST' });
            setUser(null);
        },
    }), [user, loading]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
