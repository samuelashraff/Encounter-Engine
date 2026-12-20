import { useEffect, useState, type RefObject } from 'react';

/** The element's current content size in pixels, kept up to date as it resizes. */
export function useElementSize(ref: RefObject<HTMLElement | null>) {
    const [size, setSize] = useState({ width: 0, height: 0 });

    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            setSize({ width: Math.floor(width), height: Math.floor(height) });
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);

    return size;
}
