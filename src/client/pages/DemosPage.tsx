import { useEffect } from 'react';
import { HomeSearchPage } from './HomeSearchPage.js';

export function DemosPage() {
  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Kortea · Demos';

    const existing = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    let createdMeta: HTMLMetaElement | null = null;
    const prevContent = existing?.getAttribute('content') ?? null;

    if (existing) {
      existing.setAttribute('content', 'noindex, nofollow');
    } else {
      createdMeta = document.createElement('meta');
      createdMeta.setAttribute('name', 'robots');
      createdMeta.setAttribute('content', 'noindex, nofollow');
      document.head.appendChild(createdMeta);
    }

    return () => {
      document.title = prevTitle;
      if (existing) {
        if (prevContent === null) existing.removeAttribute('content');
        else existing.setAttribute('content', prevContent);
      } else if (createdMeta && createdMeta.parentNode) {
        createdMeta.parentNode.removeChild(createdMeta);
      }
    };
  }, []);

  return <HomeSearchPage demoMode />;
}
