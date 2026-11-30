import { createContext, useContext } from 'react';
import type { Socket } from 'socket.io-client';

type SocketContextType = {
    socket: Socket | null;
};

export const SocketContext = createContext<SocketContextType>({ socket: null });

export const useSocket = () => useContext(SocketContext);
