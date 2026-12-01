'use client';

import { useState } from 'react';

import { track, type AnalyticsEvent } from '../lib/analytics';

const COPIED_RESET_MS = 1500;

export function CopyBlock({
  label,
  code,
  event,
}: {
  label: string;
  code: string;
  event: AnalyticsEvent;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(code);
    track(event);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_RESET_MS);
  };
  return (
    <div className="copy-block">
      <div className="copy-header">
        <span>{label}</span>
        <button type="button" onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}
