import { useState } from 'react';
import { Button, Divider, IconButton, ListItemIcon, Menu, MenuItem, Tooltip, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AutoStoriesOutlined from '@mui/icons-material/AutoStoriesOutlined';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import FolderOpenOutlined from '@mui/icons-material/FolderOpenOutlined';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import SaveOutlined from '@mui/icons-material/SaveOutlined';
import TopBar from './TopBar';
import CastButton from './CastButton';
import CrossedSwordsIcon from './CrossedSwordsIcon';
import type { CastMember, Member } from '../types/events';
import { useSocket } from '../context/useSocket';
import { useCopyToClipboard } from '../hooks/useCopyToClipboard';
import '../styles/SessionHeader.css';

interface SessionHeaderProps {
    sessionCode: string;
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
    /** The DM's: save the board's monsters as an encounter, or load a saved one. */
    onSaveEncounter?: () => void;
    onLoadEncounter?: () => void;
    /** The DM's, while there's no combat. */
    onStartCombat?: () => void;
}

/**
 * The session page's top bar: which session this is, who's here, inviting, and leaving.
 * Players join by typing the session code on the home page, so that's what we share.
 */
export default function SessionHeader({
    sessionCode, title, numPlayers, you, players, canFind, onFind, onLeave, onSaveEncounter, onLoadEncounter,
    onStartCombat,
}: SessionHeaderProps) {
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
            {onStartCombat && (compact ? (
                <Tooltip title="Start combat">
                    <IconButton aria-label="Start combat" onClick={onStartCombat}
                        sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
                        <CrossedSwordsIcon />
                    </IconButton>
                </Tooltip>
            ) : (
                <Button variant="outlined" color="inherit" startIcon={<CrossedSwordsIcon />} onClick={onStartCombat}
                    sx={{ borderColor: 'divider' }}>
                    Start combat
                </Button>
            ))}
            {compact ? (
                <Tooltip title="Copy session code">
                    <IconButton
                        aria-label="Copy session code"
                        onClick={() => copy(sessionCode, 'Session code')}
                        sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', '&:hover': { bgcolor: 'primary.light' } }}
                    >
                        <ContentCopyRounded />
                    </IconButton>
                </Tooltip>
            ) : (
                <Button variant="contained" startIcon={<ContentCopyRounded />} onClick={() => copy(sessionCode, 'Session code')}>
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
                {onSaveEncounter && (
                    <MenuItem
                        onClick={() => {
                            setMenuAnchor(null);
                            onSaveEncounter();
                        }}
                    >
                        <ListItemIcon><SaveOutlined fontSize="small" /></ListItemIcon>
                        Save encounter…
                    </MenuItem>
                )}
                {onLoadEncounter && (
                    <MenuItem
                        onClick={() => {
                            setMenuAnchor(null);
                            onLoadEncounter();
                        }}
                    >
                        <ListItemIcon><FolderOpenOutlined fontSize="small" /></ListItemIcon>
                        Load encounter…
                    </MenuItem>
                )}
                {(onSaveEncounter || onLoadEncounter) && <Divider />}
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
            <span className="session-code" title="Session code">{sessionCode}</span>
        </TopBar>
    );
}
