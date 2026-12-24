/**
 * Copy text to the clipboard and report whether it worked.
 *
 * The Clipboard API only exists on secure origins (https or localhost), so when playing over
 * the LAN (http://192.168.x.x) this falls back to selecting a hidden textarea and running the
 * older execCommand('copy'). Pass `container` when copying from inside a menu or dialog, so
 * the textarea sits inside its focus trap and keeps the selection.
 */
export async function copyText(text: string, container: HTMLElement = document.body): Promise<boolean> {
    if (navigator.clipboard && window.isSecureContext) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Permission denied or not focused: try the fallback below.
        }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.opacity = '0';
    container.appendChild(textarea);
    textarea.select();
    try {
        return document.execCommand('copy');
    } catch {
        return false;
    } finally {
        textarea.remove();
    }
}
