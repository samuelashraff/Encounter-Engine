import { createTheme } from '@mui/material/styles';

/** App-wide MUI theme: a dark UI with the Encounter Engine red as the primary colour. */
export const theme = createTheme({
    palette: {
        mode: 'dark',
        primary: { main: '#bb1e1e', dark: '#7a1010', contrastText: '#fff' },
        error: { main: '#bc0f0f', contrastText: '#fff' },
        success: { main: '#2e7d32', contrastText: '#fff' },
        background: { paper: '#272020' },
    },
    components: {
        // Dark-mode Paper adds a lighter overlay by default; keep the exact background colour.
        MuiPaper: {
            styleOverrides: { root: { backgroundImage: 'none' } },
        },
        // Text fields: red outline in every state, white label.
        MuiOutlinedInput: {
            styleOverrides: {
                root: ({ theme }) => ({
                    '& .MuiOutlinedInput-notchedOutline, &:hover .MuiOutlinedInput-notchedOutline, &.Mui-focused .MuiOutlinedInput-notchedOutline': {
                        borderColor: theme.palette.primary.main,
                    },
                }),
            },
        },
        MuiInputLabel: {
            styleOverrides: {
                root: ({ theme }) => ({
                    color: theme.palette.common.white,
                    '&.Mui-focused': { color: theme.palette.common.white },
                }),
            },
        },
    },
});
