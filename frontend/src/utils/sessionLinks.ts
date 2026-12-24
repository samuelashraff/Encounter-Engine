/** Accepts a session code, or (just in case) a pasted link like http://host/session/ab12cd34. */
export function sessionCodeFrom(input: string): string {
    const trimmed = input.trim();
    const fromLink = trimmed.match(/\/session\/([^/?#]+)/);
    return (fromLink ? fromLink[1] : trimmed).toLowerCase();
}
