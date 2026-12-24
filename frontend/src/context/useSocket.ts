import { createContext, useContext } from 'react';
import type { AppSocket } from '../types/events';

type SocketContextType = {
    socket: AppSocket | null;
    /** Whether the socket is connected to the server right now. */
    connected: boolean;
};

export const SocketContext = createContext<SocketContextType>({ socket: null, connected: false });

export const useSocket = () => useContext(SocketContext);
