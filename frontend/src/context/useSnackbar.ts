import { createContext, useContext } from 'react';
import type { AlertColor } from '@mui/material/Alert';

export type ShowSnackbar = (message: string, severity?: AlertColor) => void;

export const SnackbarContext = createContext<ShowSnackbar>(() => {});

/** Show a message at the top of the screen. It stays visible across page navigations. */
export const useSnackbar = () => useContext(SnackbarContext);
