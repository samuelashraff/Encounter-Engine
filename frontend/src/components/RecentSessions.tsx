import { useState } from 'react';
import { Link } from 'react-router-dom';
import ChevronRightRounded from '@mui/icons-material/ChevronRightRounded';
import { getRecentSessions } from '../utils/recentSessions';

const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

/** "just now", "5 minutes ago", "yesterday"… */
function timeAgo(timestamp: number): string {
    const seconds = Math.round((timestamp - Date.now()) / 1000);
    if (seconds > -60) return 'just now';
    const minutes = Math.round(seconds / 60);
    if (minutes > -60) return relativeTime.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (hours > -24) return relativeTime.format(hours, 'hour');
    return relativeTime.format(Math.round(hours / 24), 'day');
}

/** Sessions this browser opened before, for getting back in. Hidden when there are none. */
export default function RecentSessions() {
    const [sessions] = useState(getRecentSessions);
    if (sessions.length === 0) return null;

    return (
        <section className="home-recent" aria-labelledby="home-recent-heading">
            <h2 id="home-recent-heading" className="home-recent-heading">Recent sessions</h2>
            <ul className="home-recent-list">
                {sessions.map((session) => (
                    <li key={session.id}>
                        <Link to={`/session/${session.id}`} className="home-recent-link">
                            <span className="home-recent-text">
                                <span className="home-recent-title">{session.title}</span>
                                <span className="home-recent-meta">
                                    {session.id} · visited {timeAgo(session.visitedAt)}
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
