'use client';

import { isValidLogin } from '@carved/core';
import { useState, type FormEvent } from 'react';

import { track } from '../lib/analytics';
import {
  carvedImageUrl,
  createProfileRepoUrl,
  hostedReadmeSnippet,
  installWorkflowUrl,
  wrappedPageUrl,
  type Theme,
} from '../lib/snippets';
import { CopyBlock } from './copy-block';
import { useOrigin } from './use-origin';

const CURRENT_YEAR = new Date().getUTCFullYear();

export function Preview() {
  const origin = useOrigin();
  const [input, setInput] = useState('');
  const [theme, setTheme] = useState<Theme>('light');
  const [username, setUsername] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const login = input.trim().replace(/^@/, '');
    if (!isValidLogin(login)) {
      setError('That doesn’t look like a GitHub username.');
      return;
    }
    setError(null);
    setUsername(login);
    track('Preview');
  };

  return (
    <section className="preview" aria-labelledby="preview-title">
      <h2 id="preview-title">See your statue</h2>
      <form onSubmit={submit} className="preview-form">
        <label htmlFor="username" className="visually-hidden">
          GitHub username
        </label>
        <input
          id="username"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="your GitHub username"
          autoComplete="off"
          spellCheck={false}
        />
        <select
          value={theme}
          onChange={(event) => setTheme(event.target.value as Theme)}
          aria-label="Theme"
        >
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
        <button type="submit">Carve</button>
      </form>
      {error && <p className="error">{error}</p>}
      {username && (
        <div className="preview-result">
          {/* A plain img: the hosted endpoint renders the SVG, so next/image adds nothing. */}
          <img
            src={carvedImageUrl(origin, username, { theme })}
            alt={`${username}'s statue`}
            width={400}
          />
          <p>
            <a
              href={wrappedPageUrl(origin, username, CURRENT_YEAR)}
              onClick={() => track('Open Wrapped')}
            >
              See {username}&rsquo;s {CURRENT_YEAR} Wrapped
            </a>
          </p>
          <h3>Put it on your profile</h3>
          <p>
            <a
              className="button"
              href={installWorkflowUrl(username)}
              onClick={() => track('Install workflow')}
            >
              Add the workflow to {username}/{username}
            </a>
          </p>
          <p className="hint">
            Opens GitHub with the workflow filled in: commit it and your statue appears in your
            README within a minute, then updates daily. No profile repository yet?{' '}
            <a href={createProfileRepoUrl(username)}>
              Create {username}/{username}
            </a>{' '}
            first.
          </p>
          <CopyBlock
            label="Or paste the hosted image into your README (public contributions only)"
            code={hostedReadmeSnippet(origin, username)}
            event="Copy hosted snippet"
          />
        </div>
      )}
    </section>
  );
}
