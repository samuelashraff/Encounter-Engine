import { Button } from '@mui/material';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import { useCopyToClipboard } from '../hooks/useCopyToClipboard';
import '../styles/EmptyBoardHint.css';

/**
 * Shown over the board until the first token is placed. Only the button takes the pointer,
 * so monsters can still be dropped (and the board panned) through the card.
 */
export default function EmptyBoardHint({ sessionId }: { sessionId: string }) {
    const copy = useCopyToClipboard();

    return (
        <div className="empty-board">
            <div className="empty-board-card">
                <h2 className="empty-board-title">The board is empty</h2>
                <p className="empty-board-text">
                    Drag a monster from the panel on the left to place it. Players join by entering
                    the code <strong className="empty-board-code">{sessionId}</strong> on the home page.
                </p>
                <Button
                    variant="contained"
                    startIcon={<ContentCopyRounded />}
                    onClick={() => copy(sessionId, 'Session code')}
                    sx={{ mt: 0.5, pointerEvents: 'auto' }}
                >
                    Copy session code
                </Button>
            </div>
        </div>
    );
}
