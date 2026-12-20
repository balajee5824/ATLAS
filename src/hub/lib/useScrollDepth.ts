import { useEffect, useRef, useState } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Lightweight, GPU-composited scroll-reveal hook for authenticated app-shell sections.
 * Content starts visible immediately when reduced motion is requested or IntersectionObserver
 * is unavailable, and settles within 220ms using transform/opacity only.
 */
export function useRevealOnScroll<T extends HTMLElement>(delayMs = 0) {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return prefersReducedMotion() || typeof IntersectionObserver === 'undefined';
  });

  useEffect(() => {
    if (visible) return;
    const node = ref.current;
    if (!node) {
      setVisible(true);
      return;
    }

    let timer: number | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (delayMs > 0) {
              timer = window.setTimeout(() => setVisible(true), delayMs);
            } else {
              setVisible(true);
            }
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -24px 0px' },
    );

    observer.observe(node);

    // Safety fallback so content can never remain stuck invisible on fast jumps
    const fallback = window.setTimeout(() => setVisible(true), 600 + delayMs);

    return () => {
      observer.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
      window.clearTimeout(fallback);
    };
  }, [delayMs, visible]);

  return {
    ref,
    revealProps: {
      'data-visible': visible ? 'true' : 'false',
    } as const,
  };
}

/**
 * Tracks whether the viewport has scrolled past a small threshold so sticky app headers
 * can softly deepen their elevation shadow as content slides beneath them.
 */
export function useScrollElevated(thresholdPx = 10): boolean {
  const [elevated, setElevated] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId: number | null = null;

    const update = () => {
      rafId = null;
      const next = window.scrollY > thresholdPx;
      setElevated((prev) => (prev === next ? prev : next));
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [thresholdPx]);

  return elevated;
}
