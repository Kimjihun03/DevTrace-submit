'use client';

import { useEffect } from 'react';

export function HomeReveals() {
  useEffect(() => {
    const root = document.getElementById('home-content');
    if (!root || !('IntersectionObserver' in window)) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (motion.matches) return;

    const pending = new Set<HTMLElement>();
    const reveal = (element: HTMLElement) => {
      if (!pending.delete(element)) return;
      element.dataset.reveal = 'shown';
      observer.unobserve(element);
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.12) reveal(entry.target as HTMLElement);
      }
    }, { threshold: 0.12 });
    for (const element of root.querySelectorAll<HTMLElement>('[data-home-reveal]')) {
      if (element.getBoundingClientRect().top > window.innerHeight) {
        pending.add(element);
        element.dataset.reveal = 'pending';
        observer.observe(element);
      }
    }

    const revealFocused = (event: FocusEvent) => {
      const element = (event.target as HTMLElement).closest<HTMLElement>('[data-home-reveal]');
      if (element) reveal(element);
    };
    const showPending = () => {
      for (const element of pending) reveal(element);
    };
    root.addEventListener('focusin', revealFocused);
    motion.addEventListener('change', showPending);
    window.addEventListener('pagehide', showPending);
    return () => {
      observer.disconnect();
      root.removeEventListener('focusin', revealFocused);
      motion.removeEventListener('change', showPending);
      window.removeEventListener('pagehide', showPending);
      for (const element of pending) delete element.dataset.reveal;
    };
  }, []);
  return null;
}
