/** D&D creature sizes, as the backend stores them. */
export type MonsterSize = 'tiny' | 'small' | 'medium' | 'large' | 'huge' | 'gargantuan';

export interface Monster {
    index: string;
    name: string;
    image?: string | null;
    hp?: number | null;
    type?: string | null;
    cr?: number | null;
    /** Missing on tokens placed before sizes existed; treat that as medium. */
    size?: MonsterSize | null;
}
