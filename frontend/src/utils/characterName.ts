const STORAGE_KEY = 'encounter-engine.character-name';

/** The character name this browser last joined a session with, to pre-fill the next one. */
export function getSavedCharacterName(): string {
    try {
        return localStorage.getItem(STORAGE_KEY) ?? '';
    } catch {
        return '';
    }
}

export function saveCharacterName(name: string) {
    try {
        localStorage.setItem(STORAGE_KEY, name);
    } catch {
        // Storage blocked: it's only a convenience.
    }
}
