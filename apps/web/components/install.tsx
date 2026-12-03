'use client';

import { actionReadmeSnippet, actionWorkflowYaml, hostedReadmeSnippet } from '../lib/snippets';
import { CopyBlock } from './copy-block';
import { useOrigin } from './use-origin';

export function Install() {
  const origin = useOrigin();
  return (
    <section aria-labelledby="install-title">
      <h2 id="install-title">Two ways to install</h2>
      <table className="comparison">
        <thead>
          <tr>
            <th />
            <th>Hosted URL</th>
            <th>GitHub Action</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>Setup</th>
            <td>Paste one snippet</td>
            <td>Add a workflow to your profile repo</td>
          </tr>
          <tr>
            <th>Contributions counted</th>
            <td>Public only</td>
            <td>Public, plus private with a personal access token</td>
          </tr>
          <tr>
            <th>Updates</th>
            <td>Daily, cached at the edge</td>
            <td>On your schedule (daily by default)</td>
          </tr>
          <tr>
            <th>December extras</th>
            <td>Wrapped image and page</td>
            <td>Wrapped image, share image, GIF and MP4</td>
          </tr>
        </tbody>
      </table>

      <h3>Hosted URL</h3>
      <CopyBlock
        label="README snippet"
        code={hostedReadmeSnippet(origin, 'YOUR_USERNAME')}
        event="Copy hosted snippet"
      />

      <h3>GitHub Action</h3>
      <p>
        Enter your username above for a one-click install, or add this as{' '}
        <code>.github/workflows/carved.yml</code> in your <code>&lt;you&gt;/&lt;you&gt;</code>{' '}
        profile repository. It runs as soon as it&rsquo;s added, publishes your statue to an{' '}
        <code>output</code> branch and keeps the image in your README up to date.
      </p>
      <CopyBlock label="Workflow" code={actionWorkflowYaml()} event="Copy workflow" />
      <CopyBlock
        label="README snippet, only if you set update_readme: false and place the image yourself"
        code={actionReadmeSnippet('YOUR_USERNAME')}
        event="Copy README snippet"
      />
    </section>
  );
}
