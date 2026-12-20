import { useCallback, useState, type ReactNode } from 'react';
import type { AlertColor } from '@mui/material/Alert';
import SessionSnackbar from '../components/SessionSnackbar';
import { SnackbarContext, type ShowSnackbar } from './useSnackbar';

interface SnackbarMessage {
    message: string;
    severity: AlertColor;
    id: number; // a new id remounts the snackbar, restarting its auto-hide timer
}

/** One snackbar for the whole app, above the routes, so messages survive navigation. */
export function SnackbarProvider({ children }: { children: ReactNode }) {
    const [current, setCurrent] = useState<SnackbarMessage | null>(null);
    const [open, setOpen] = useState(false);

    const show = useCallback<ShowSnackbar>((message, severity = 'success') => {
        setCurrent({ message, severity, id: Date.now() });
        setOpen(true);
    }, []);

    return (
        <SnackbarContext.Provider value={show}>
            {children}
            {current && (
                <SessionSnackbar
                    key={current.id}
                    open={open}
                    message={current.message}
                    severity={current.severity}
                    onClose={() => setOpen(false)}
                />
            )}
        </SnackbarContext.Provider>
    );
}
