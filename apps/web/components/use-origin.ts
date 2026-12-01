'use client';

import { useEffect, useState } from 'react';

/** Placeholder until the page knows which domain it is served from. */
export const ORIGIN_PLACEHOLDER = 'https://your-github-carved-domain';

/** The site's own origin; the hosted endpoint shares it. */
export function useOrigin(): string {
  const [origin, setOrigin] = useState(ORIGIN_PLACEHOLDER);
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}
