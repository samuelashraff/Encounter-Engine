import React, { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { BACKEND_URL } from '../config';
import type { AppSocket } from '../types/events';
import { getPlayerId } from '../utils/playerId';
import { SocketContext } from './useSocket';
import { useAuth } from './useAuth';

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [socket, setSocket] = useState<AppSocket | null>(null);
    const [connected, setConnected] = useState(false);
    const { user, loading } = useAuth();
    const userId = user?.id ?? null;

    // The server learns who's logged in from the login cookie when the socket connects, so
    // connect once we know (not twice at startup), and reconnect when that changes.
    useEffect(() => {
        if (loading) return;
        // The player id identifies this browser across reloads and reconnects.
        const socketIo: AppSocket = io(BACKEND_URL, {
            auth: { player_id: getPlayerId() },
            withCredentials: true, // send the login cookie (the backend is on another port)
        });
        const onConnect = () => setConnected(true);
        const onDisconnect = () => setConnected(false);
        socketIo.on('connect', onConnect);
        socketIo.on('disconnect', onDisconnect);
        setConnected(false);
        setSocket(socketIo);

        return () => {
            socketIo.off('connect', onConnect);
            socketIo.off('disconnect', onDisconnect);
            socketIo.disconnect();
        };
    }, [loading, userId]);

    const value = useMemo(() => ({ socket, connected }), [socket, connected]);

    return (
        <SocketContext.Provider value={value}>
            {children}
        </SocketContext.Provider>
    );
};
