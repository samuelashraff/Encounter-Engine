import React, { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { BACKEND_URL } from '../config';
import type { AppSocket } from '../types/events';
import { SocketContext } from './useSocket';

export const SocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [socket, setSocket] = useState<AppSocket | null>(null);

    useEffect(() => {
        const socketIo: AppSocket = io(BACKEND_URL);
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