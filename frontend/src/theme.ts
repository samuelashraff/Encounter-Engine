import { createTheme } from '@mui/material/styles';

/** The battle board's colours (drawn with Konva, so read from the theme object, not CSS). */
interface BoardPalette {
    main: string;
    edge: string;
    /** The grid lines between squares. */
    grid: string;
    token: string;
    /** The ring around player tokens (monsters' is the error red). */
    player: string;
}

// Extra palette tokens. Like the built-in ones, each becomes a CSS variable
// (e.g. palette.board.edge -> --mui-palette-board-edge) that the plain CSS files use.
declare module '@mui/material/styles' {
    interface TypeBackground {
        /** Inputs, buttons and other elements that sit on top of a panel. */
        raised: string;
    }
    interface Palette {
        board: BoardPalette;
    }
    interface PaletteOptions {
        board?: BoardPalette;
    }
}

const headingFont = "'Cinzel', Georgia, serif";

/**
 * App-wide MUI theme: "Stone & Brass". Neutral charcoal surfaces with a muted brass accent.
 * Red is kept for meaning (errors, deleting, monsters on the board), not decoration.
 *
 * `cssVariables` exposes the palette and type scale as CSS variables on :root, so the plain
 * CSS files use var(--mui-palette-…) and var(--mui-font-…) instead of hard-coding colours.
 */
export const theme = createTheme({
    cssVariables: true,
    palette: {
        mode: 'dark',
        primary: { main: '#d4a84b', light: '#e0b85e', dark: '#b08a35', contrastText: '#1c1608' },
        // main is dark enough for white text on filled alerts; light is for icons and outlines.
        error: { main: '#cd3539', light: '#e5484d', dark: '#a8282c', contrastText: '#fff' },
        success: { main: '#2e7d32', light: '#46a758', contrastText: '#fff' },
        background: { default: '#121215', paper: '#1b1b20', raised: '#26262d' },
        text: { primary: '#ececf1', secondary: '#a3a3ae' },
        divider: '#35353f',
        board: { main: '#1f1d1a', edge: '#3d3930', grid: 'rgba(255, 255, 255, 0.08)', token: '#2b2925', player: '#79b0f2' },
    },
    typography: {
        fontFamily: "'Inter', system-ui, sans-serif",
        h1: { fontFamily: headingFont, fontWeight: 700 },
        h2: { fontFamily: headingFont, fontWeight: 700 },
        h3: { fontFamily: headingFont, fontWeight: 700 },
        h4: { fontFamily: headingFont, fontWeight: 700 },
        h5: { fontFamily: headingFont, fontWeight: 700 },
        h6: { fontFamily: headingFont, fontWeight: 700 },
        button: { textTransform: 'none', fontWeight: 600 },
    },
    shape: { borderRadius: 8 },
    components: {
        // Dark-mode Paper adds a lighter overlay by default; keep the exact background colour.
        MuiPaper: {
            styleOverrides: { root: { backgroundImage: 'none' } },
        },
    },
});
