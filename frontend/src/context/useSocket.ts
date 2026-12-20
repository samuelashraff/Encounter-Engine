import { createContext, useContext } from 'react';
import type { AppSocket } from '../types/events';

type SocketContextType = {
    socket: AppSocket | null;
};

export const SocketContext = createContext<SocketContextType>({ socket: null });

export const useSocket = () => useContext(SocketContext);
