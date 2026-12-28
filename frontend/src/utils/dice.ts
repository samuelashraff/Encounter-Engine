/**
 * A d20 roll, 1 to 20, from the browser's cryptographic random numbers. (A 3D die that tumbles
 * across the screen is issue #34; it would show this result.)
 */
export function rollD20(): number {
    const values = new Uint32Array(1);
    // Only accept values below a multiple of 20, so every face is equally likely.
    const limit = Math.floor(0x1_0000_0000 / 20) * 20;
    do {
        crypto.getRandomValues(values);
    } while (values[0] >= limit);
    return (values[0] % 20) + 1;
}
