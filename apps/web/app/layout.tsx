import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { PLAUSIBLE_DOMAIN } from '../lib/analytics';
import './globals.css';

export const metadata: Metadata = {
  title: 'GitHub Carved: your year, carved in marble',
  description:
    'Turn your GitHub contributions into a marble bust that is carved a little more each month and revealed every December.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        {/* A ternary, not &&: an empty-string domain would render a stray text node and break hydration. */}
        {PLAUSIBLE_DOMAIN ? (
          <script
            defer
            data-domain={PLAUSIBLE_DOMAIN}
            src="https://plausible.io/js/script.tagged-events.js"
          />
        ) : null}
      </head>
      <body>
        <main>{children}</main>
        <footer>
          <a href="/credits/">Statue credits</a> ·{' '}
          <a href="https://github.com/adriandbf/github-carved">Source on GitHub</a>
        </footer>
      </body>
    </html>
  );
}
