import Snackbar from '@mui/material/Snackbar';
import MuiAlert from '@mui/material/Alert';
import type { AlertColor } from '@mui/material/Alert';

interface SessionSnackbarProps {
    open: boolean;
    message: string;
    severity: AlertColor;
    onClose: () => void;
}

export default function SessionSnackbar({
    open,
    message,
    severity,
    onClose,
}: SessionSnackbarProps) {
    return (
        <Snackbar
            open={open}
            // Errors stay longer: some carry text to copy by hand. Hovering pauses the timer.
            autoHideDuration={severity === 'error' ? 6000 : 3000}
            onClose={onClose}
            // Bottom centre, clear of the top bar's controls.
            anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
            <MuiAlert
                onClose={onClose}
                severity={severity}
                sx={{
                    width: '100%',
                    bgcolor: `${severity}.main`, // from the theme palette
                    fontWeight: 500,
                }}
                elevation={6}
                variant="filled"
            >
                {message}
            </MuiAlert>
        </Snackbar>
    );
}
