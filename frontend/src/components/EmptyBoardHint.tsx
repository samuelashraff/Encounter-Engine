import { Button } from '@mui/material';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import { useCopyToClipboard } from '../hooks/useCopyToClipboard';
import '../styles/EmptyBoardHint.css';

/**
 * Shown over the board until the first token is placed. Only the button takes the pointer,
 * so monsters can still be dropped (and the board panned) through the card.
 */
export default function EmptyBoardHint({ sessionCode, forDm }: { sessionCode: string; forDm: boolean }) {
    const copy = useCopyToClipboard();

    return (
        <div className="empty-board">
            <div className="empty-board-card">
                <h2 className="empty-board-title">The board is empty</h2>
                <p className="empty-board-text">
                    {forDm
                        ? 'Drag a monster from the panel on the left to place it.'
                        : "When you're ready, drag your token from the starting area onto the board."}
                    {' '}Players join by entering the code{' '}
                    <strong className="empty-board-code">{sessionCode}</strong> on the home page.
                </p>
                <Button
                    variant="contained"
                    startIcon={<ContentCopyRounded />}
                    onClick={() => copy(sessionCode, 'Session code')}
                    sx={{ mt: 0.5, pointerEvents: 'auto' }}
                >
                    Copy session code
                </Button>
            </div>
        </div>
    );
}
