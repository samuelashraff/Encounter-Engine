import React, { useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { BACKEND_URL } from '../config';
import type { AppSocket } from '../types/events';
import { getPlayerId } from '../utils/playerId';
import { SocketContext } from './useSocket';

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [socket, setSocket] = useState<AppSocket | null>(null);
    const [connected, setConnected] = useState(false);

    useEffect(() => {
        // The player id identifies this browser across reloads and reconnects.
        const socketIo: AppSocket = io(BACKEND_URL, { auth: { player_id: getPlayerId() } });
        const onConnect = () => setConnected(true);
        const onDisconnect = () => setConnected(false);
        socketIo.on('connect', onConnect);
        socketIo.on('disconnect', onDisconnect);
        setSocket(socketIo);

        return () => {
            socketIo.off('connect', onConnect);
            socketIo.off('disconnect', onDisconnect);
            socketIo.disconnect();
        };
    }, []);

    const value = useMemo(() => ({ socket, connected }), [socket, connected]);

    return (
        <SocketContext.Provider value={value}>
            {children}
        </SocketContext.Provider>
    );
};
