import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, Divider, ListItemIcon, Menu, MenuItem } from '@mui/material';
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import LoginRounded from '@mui/icons-material/LoginRounded';
import LogoutRounded from '@mui/icons-material/LogoutRounded';
import { useAuth } from '../context/useAuth';
import { useSnackbar } from '../context/useSnackbar';
import { errorMessage } from '../utils/errors';

/** Top-right of every page: "Log in", or your name with a menu to log out. */
export default function AccountButton() {
    const { user, loading, logOut } = useAuth();
    const showSnackbar = useSnackbar();
    const location = useLocation();
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);

    const onAuthPage = location.pathname === '/login' || location.pathname === '/signup';
    if (loading || (!user && onAuthPage)) return null;

    if (!user) {
        return (
            <Button
                component={Link}
                to="/login"
                state={{ from: location.pathname }}
                color="inherit"
                startIcon={<LoginRounded />}
                sx={{ color: 'text.secondary', flex: 'none' }}
            >
                <span className="account-label">Log in</span>
            </Button>
        );
    }

    return (
        <>
            <Button
                color="inherit"
                startIcon={<AccountCircleOutlined />}
                aria-haspopup="menu"
                aria-expanded={anchor ? 'true' : undefined}
                aria-label={`Account: ${user.display_name}`}
                onClick={(e) => setAnchor(e.currentTarget)}
                sx={{ color: 'text.secondary', flex: 'none', maxWidth: 180 }}
            >
                <span className="account-label">{user.display_name}</span>
            </Button>
            <Menu
                anchorEl={anchor}
                open={!!anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: 1, minWidth: 220, border: 1, borderColor: 'divider' } } }}
            >
                <MenuItem disabled sx={{ opacity: '1 !important', fontSize: '0.8125rem' }}>{user.email}</MenuItem>
                <Divider />
                <MenuItem
                    onClick={async () => {
                        setAnchor(null);
                        try {
                            await logOut();
                        } catch (err) {
                            showSnackbar(errorMessage(err), 'error');
                        }
                    }}
                >
                    <ListItemIcon><LogoutRounded fontSize="small" /></ListItemIcon>
                    Log out
                </MenuItem>
            </Menu>
        </>
    );
}
