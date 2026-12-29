import { SvgIcon, type SvgIconProps } from '@mui/material';

/** Two crossed swords, for starting combat (Material Icons has no swords). */
export default function CrossedSwordsIcon(props: SvgIconProps) {
    return (
        <SvgIcon {...props}>
            <g fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round">
                {/* Each sword: blade and grip as one line, then its crossguard. */}
                <path d="M3 3 19 19M13 17l4-4" />
                <path d="M21 3 5 19M7 13l4 4" />
            </g>
            <circle cx="20.2" cy="20.2" r="1.4" fill="currentColor" />
            <circle cx="3.8" cy="20.2" r="1.4" fill="currentColor" />
        </SvgIcon>
    );
}
