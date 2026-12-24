import { useState } from 'react';
import { Button, Divider, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import LinkRounded from '@mui/icons-material/LinkRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import PeopleAltOutlined from '@mui/icons-material/PeopleAltOutlined';
import TopBar from './TopBar';
import { useSocket } from '../context/useSocket';
import { useSnackbar } from '../context/useSnackbar';
import { copyText } from '../utils/clipboard';
import '../styles/SessionHeader.css';

interface SessionHeaderProps {
    sessionId: string;
    /** Empty until we've joined. */
    title: string;
    numPlayers?: number;
    onLeave: () => void;
}

/** The session page's top bar: which session this is, who's here, inviting, and leaving. */
export default function SessionHeader({ sessionId, title, numPlayers, onLeave }: SessionHeaderProps) {
    const { connected } = useSocket();
    const showSnackbar = useSnackbar();
    const compact = useMediaQuery(useTheme().breakpoints.down('md'));
    const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

    const inviteLink = `${window.location.origin}/session/${sessionId}`;

    async function copy(text: string, what: string, container?: HTMLElement) {
        if (await copyText(text, container)) {
            showSnackbar(`${what} copied.`);
        } else {
            showSnackbar(`Couldn't copy automatically. ${what}: ${text}`, 'error');
        }
    }

    const actions = (
        <>
            <span className={connected ? 'session-status' : 'session-status is-offline'} role="status">
                <span className="session-status-dot" aria-hidden="true" />
                <span className="session-status-label">{connected ? 'Connected' : 'Connecting…'}</span>
            </span>
            {numPlayers !== undefined && (
                <span className="session-players" title="Players in this session">
                    <PeopleAltOutlined fontSize="small" aria-hidden="true" />
                    {numPlayers}<span className="session-players-label">&nbsp;{numPlayers === 1 ? 'player' : 'players'}</span>
                </span>
            )}
            {compact ? (
                <Tooltip title="Copy invite link">
                    <IconButton
                        aria-label="Copy invite link"
                        onClick={() => copy(inviteLink, 'Invite link')}
                        sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', '&:hover': { bgcolor: 'primary.light' } }}
                    >
                        <LinkRounded />
                    </IconButton>
                </Tooltip>
            ) : (
                <Button variant="contained" startIcon={<LinkRounded />} onClick={() => copy(inviteLink, 'Invite link')}>
                    Copy invite link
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
                    onClick={async (e) => {
                        await copy(sessionId, 'Session code', e.currentTarget);
                        setMenuAnchor(null);
                    }}
                >
                    <ListItemIcon><ContentCopyRounded fontSize="small" /></ListItemIcon>
                    Copy session code
                </MenuItem>
                <Divider />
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
