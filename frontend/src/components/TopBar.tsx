import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import AccountButton from './AccountButton';
import '../styles/TopBar.css';

/** The app's mark: a twenty-sided die. */
function D20Icon() {
    return (
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"
            strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
            <path d="M12 2 21 7 21 17 12 22 3 17 3 7Z" />
            <path d="M12 7.5 16.8 15.5 7.2 15.5Z" />
            <path d="M12 7.5 3 7M12 7.5 21 7M7.2 15.5 3 7M7.2 15.5 3 17M7.2 15.5 12 22M16.8 15.5 12 22M16.8 15.5 21 17M16.8 15.5 21 7" />
        </svg>
    );
}

interface TopBarProps {
    /** Left side, after the logo: the app name or the session's title. */
    children?: ReactNode;
    /** Right side: status and buttons. */
    actions?: ReactNode;
}

/** The bar across the top of every page. The logo links home; the account button is last. */
export default function TopBar({ children, actions }: TopBarProps) {
    return (
        <header className="topbar">
            <Link to="/" className="topbar-logo" aria-label="Encounter Engine home">
                <D20Icon />
            </Link>
            <div className="topbar-title">{children}</div>
            {actions && <div className="topbar-actions">{actions}</div>}
            <AccountButton />
        </header>
    );
}
