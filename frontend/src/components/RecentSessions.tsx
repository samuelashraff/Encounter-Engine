import { useState } from 'react';
import { Link } from 'react-router-dom';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import { getRecentSessions } from '../utils/recentSessions';
import { timeAgo } from '../utils/timeAgo';

/**
 * Sessions this browser opened before, for getting back in, except `exclude` (your own, which
 * "My sessions" lists). Hidden when there are none.
 */
export default function RecentSessions({ exclude }: { exclude?: ReadonlySet<string> }) {
    const [recent] = useState(getRecentSessions);
    const sessions = exclude ? recent.filter((session) => !exclude.has(session.code)) : recent;
    if (sessions.length === 0) return null;

    return (
        <section className="home-recent" aria-labelledby="home-recent-heading">
            <h2 id="home-recent-heading" className="home-recent-heading">Recent sessions</h2>
            <ul className="home-recent-list">
                {sessions.map((session) => (
                    <li key={session.code}>
                        <Link to={`/session/${session.code}`} className="home-recent-link">
                            <span className="home-recent-text">
                                <span className="home-recent-title">{session.title}</span>
                                <span className="home-recent-meta">
                                    {session.code} · visited {timeAgo(session.visitedAt)}
                                </span>
                            </span>
                            <ChevronRightRounded fontSize="small" aria-hidden="true" />
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );
}
