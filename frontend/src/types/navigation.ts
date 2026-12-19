import type { AlertColor } from '@mui/material/Alert';

/** A message for the home page to show after navigating there (e.g. after leaving a session). */
export interface HomeNotice {
    message: string;
    severity: AlertColor;
}
