import React, { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { BACKEND_URL } from '../config';
import type { AppSocket } from '../types/events';
import { getPlayerId } from '../utils/playerId';
import { SocketContext } from './useSocket';

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [socket, setSocket] = useState<AppSocket | null>(null);

    useEffect(() => {
        // The player id identifies this browser across reloads and reconnects.
        const socketIo: AppSocket = io(BACKEND_URL, { auth: { player_id: getPlayerId() } });
        setSocket(socketIo);

        return () => {
            socketIo.disconnect();
        };
    }, []);

    return (
        <SocketContext.Provider value={{ socket }}>
            {children}
        </SocketContext.Provider>
    );
};