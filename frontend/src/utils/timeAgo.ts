const relativeTime = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

/** "just now", "5 minutes ago", "yesterday", "3 days ago"… for a past moment (ms since epoch). */
export function timeAgo(timestamp: number): string {
    const seconds = Math.round((timestamp - Date.now()) / 1000);
    if (seconds > -60) return 'just now';
    const minutes = Math.round(seconds / 60);
    if (minutes > -60) return relativeTime.format(minutes, 'minute');
    const hours = Math.round(minutes / 60);
    if (hours > -24) return relativeTime.format(hours, 'hour');
    return relativeTime.format(Math.round(hours / 24), 'day');
}
