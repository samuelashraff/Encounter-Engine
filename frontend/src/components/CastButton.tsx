import { useState } from 'react';
import { Button, IconButton, Popover, Tooltip } from '@mui/material';
import AutoStoriesOutlined from '@mui/icons-material/AutoStoriesOutlined';
import MyLocationRounded from '@mui/icons-material/MyLocationRounded';
import PeopleAltOutlined from '@mui/icons-material/PeopleAltOutlined';
import PersonOutlineRounded from '@mui/icons-material/PersonOutlineRounded';
import type { CastMember, Member } from '../types/events';
import '../styles/CastButton.css';

interface CastButtonProps {
    /** People connected right now, including anyone who hasn't chosen a role yet. */
    numPlayers: number;
    players: CastMember[];
    you: Member | null;
    /** Whether a member has a token to find. */
    canFind: (memberId: string) => boolean;
    /** Pan the board to a member's token. */
    onFind: (memberId: string) => void;
}

/** "3 online" in the top bar; opens the list of who's in the session (DM first). */
export default function CastButton({ numPlayers, players, you, canFind, onFind }: CastButtonProps) {
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);
    const stillChoosing = Math.max(0, numPlayers - players.filter((p) => p.online).length);

    return (
        <>
            <Button
                color="inherit"
                startIcon={<PeopleAltOutlined fontSize="small" />}
                aria-haspopup="dialog"
                aria-expanded={anchor ? 'true' : undefined}
                aria-label={`${numPlayers} online: show who's in the session`}
                onClick={(e) => setAnchor(e.currentTarget)}
                sx={{ color: 'text.secondary', fontWeight: 500, minWidth: 0, whiteSpace: 'nowrap' }}
            >
                {numPlayers}<span className="session-players-label">&nbsp;online</span>
            </Button>
            <Popover
                open={!!anchor}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: 1, width: 260, border: 1, borderColor: 'divider' } } }}
            >
                <div className="cast">
                    <h2 className="cast-heading">In this session</h2>
                    {players.length === 0 ? (
                        <p className="cast-note">Nobody has chosen a role yet.</p>
                    ) : (
                        <ul className="cast-list">
                            {players.map((p) => (
                                <li key={p.id} className={p.online ? 'cast-member' : 'cast-member is-offline'}>
                                    {p.role === 'dm'
                                        ? <AutoStoriesOutlined fontSize="small" aria-hidden="true" />
                                        : <PersonOutlineRounded fontSize="small" aria-hidden="true" />}
                                    <span className="cast-name">
                                        {p.role === 'dm' ? 'Dungeon Master' : p.name}
                                        {p.id === you?.id && <span className="cast-you"> (you)</span>}
                                    </span>
                                    {!p.online && <span className="cast-status">offline</span>}
                                    {p.role === 'player' && canFind(p.id) && (
                                        <Tooltip title="Find on the board">
                                            <IconButton
                                                size="small"
                                                aria-label={`Find ${p.name} on the board`}
                                                onClick={() => {
                                                    setAnchor(null);
                                                    onFind(p.id);
                                                }}
                                                sx={{ mr: -1 }}
                                            >
                                                <MyLocationRounded fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                    {stillChoosing > 0 && (
                        <p className="cast-note">
                            {stillChoosing === 1 ? '1 person is' : `${stillChoosing} people are`} still choosing a role.
                        </p>
                    )}
                </div>
            </Popover>
        </>
    );
}
