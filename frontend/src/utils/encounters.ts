/** "1 monster", "3 monsters". */
export function monsterCount(count: number): string {
    return `${count} monster${count === 1 ? '' : 's'}`;
}
