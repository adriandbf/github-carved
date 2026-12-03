/** Privacy-friendly event tracking via Plausible, only when the site is built with a domain. */

export type AnalyticsEvent =
  | 'Preview'
  | 'Copy hosted snippet'
  | 'Copy workflow'
  | 'Copy README snippet'
  | 'Open Wrapped'
  | 'Install workflow';

export const PLAUSIBLE_DOMAIN = process.env.NEXT_PUBLIC_PLAUSIBLE_DOMAIN ?? '';

type Plausible = (event: string, options?: { props?: Record<string, string> }) => void;

export function track(event: AnalyticsEvent, props?: Record<string, string>): void {
  if (typeof window === 'undefined') return;
  const plausible = (window as { plausible?: Plausible }).plausible;
  plausible?.(event, props ? { props } : undefined);
}
