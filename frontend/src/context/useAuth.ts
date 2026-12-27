import { createContext, useContext } from 'react';
import type { User } from '../types/auth';

export interface AuthContextValue {
    /** The logged-in account, or null for a guest. */
    user: User | null;
    /** True until we know whether this browser is logged in. */
    loading: boolean;
    /** Each throws a ServerException (e.g. email_taken, invalid_credentials) if refused. */
    signUp: (email: string, password: string, displayName: string) => Promise<void>;
    logIn: (email: string, password: string) => Promise<void>;
    logOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
    const auth = useContext(AuthContext);
    if (!auth) throw new Error('useAuth must be used inside an AuthProvider');
    return auth;
}
