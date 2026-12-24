import { useCallback } from 'react';
import { useSnackbar } from '../context/useSnackbar';
import { copyText } from '../utils/clipboard';

/**
 * Returns `copy(text, what)`: copies and says whether it worked. If copying fails, the message
 * shows the text so it can be copied by hand.
 */
export function useCopyToClipboard() {
    const showSnackbar = useSnackbar();

    return useCallback(async (text: string, what: string) => {
        if (await copyText(text)) {
            showSnackbar(`${what} copied.`);
        } else {
            showSnackbar(`Couldn't copy automatically. ${what}: ${text}`, 'error');
        }
    }, [showSnackbar]);
}
