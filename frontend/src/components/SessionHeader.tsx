import { useState } from 'react';
import { Button, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AutoStoriesOutlined from '@mui/icons-material/AutoStoriesOutlined';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import TopBar from './TopBar';
import CastButton from './CastButton';
import type { CastMember, Member } from '../types/events';
import { useSocket } from '../context/useSocket';
import { useCopyToClipboard } from '../hooks/useCopyToClipboard';
import '../styles/SessionHeader.css';

interface SessionHeaderProps {
    sessionId: string;
    /** Empty until we've joined. */
    title: string;
    numPlayers?: number;
    /** This browser's role, once chosen. */
    you: Member | null;
    players: CastMember[];
    /** Whether a member has a token on the board (or in the starting area) to find. */
    canFind: (memberId: string) => boolean;
    /** Pan the board to a member's token. */
    onFind: (memberId: string) => void;
    onLeave: () => void;
}

/**
 * The session page's top bar: which session this is, who's here, inviting, and leaving.
 * Players join by typing the session code on the home page, so that's what we share.
 */
export default function SessionHeader({ sessionId, title, numPlayers, you, players, canFind, onFind, onLeave }: SessionHeaderProps) {
    const { connected } = useSocket();
    const copy = useCopyToClipboard();
    const compact = useMediaQuery(useTheme().breakpoints.down('md'));
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

    const actions = (
        <>
            <span className={connected ? 'session-status' : 'session-status is-offline'} role="status">
                <span className="session-status-dot" aria-hidden="true" />
                <span className="session-status-label">{connected ? 'Connected' : 'Connecting…'}</span>
            </span>
            {you?.role === 'dm' && (
                <span className="session-you" title="You're the DM">
                    <AutoStoriesOutlined fontSize="small" aria-hidden="true" />
                    <span className="session-you-label">DM</span>
                </span>
            )}
            {you?.role === 'player' && (
                // Your character's name; click it to find your token on the board.
                <button
                    type="button"
                    className="session-you is-button"
                    title={`You're playing ${you.name}. Click to find your token.`}
                    onClick={() => onFind(you.id)}
                    disabled={!canFind(you.id)}
                >
                    <PersonOutlineRounded fontSize="small" aria-hidden="true" />
                    <span className="session-you-label">{you.name}</span>
                </button>
            )}
            {numPlayers !== undefined && (
                <CastButton numPlayers={numPlayers} players={players} you={you} canFind={canFind} onFind={onFind} />
            )}
            {compact ? (
                <Tooltip title="Copy session code">
                    <IconButton
                        aria-label="Copy session code"
                        onClick={() => copy(sessionId, 'Session code')}
                        sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', '&:hover': { bgcolor: 'primary.light' } }}
                    >
                        <ContentCopyRounded />
                    </IconButton>
                </Tooltip>
            ) : (
                <Button variant="contained" startIcon={<ContentCopyRounded />} onClick={() => copy(sessionId, 'Session code')}>
                    Copy session code
                </Button>
            )}
            <IconButton
                aria-label="Session menu"
                aria-haspopup="menu"
                aria-expanded={menuAnchor ? 'true' : undefined}
                onClick={(e) => setMenuAnchor(e.currentTarget)}
                sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: menuAnchor ? 'background.raised' : undefined }}
            >
                <MoreHoriz />
            </IconButton>
            <Menu
                anchorEl={menuAnchor}
                open={!!menuAnchor}
                onClose={() => setMenuAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: 1, minWidth: 220, border: 1, borderColor: 'divider' } } }}
            >
                <MenuItem
                    onClick={() => {
                        setMenuAnchor(null);
                        onLeave();
                    }}
                >
                    <ListItemIcon><LogoutRounded fontSize="small" /></ListItemIcon>
                    Leave session
                </MenuItem>
            </Menu>
        </>
    );

    return (
        <TopBar actions={actions}>
            <div className="topbar-divider" aria-hidden="true" />
            {title && <h1 className="session-title">{title}</h1>}
            <span className="session-code" title="Session code">{sessionId}</span>
        </TopBar>
    );
}
