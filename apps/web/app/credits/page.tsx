import type { Metadata } from 'next';

import { loadPackCredits } from '../../lib/credits';

export const metadata: Metadata = { title: 'Statue credits · GitHub Carved' };

export default function Credits() {
  const packs = loadPackCredits();
  return (
    <>
      <h1>Statue credits</h1>
      <p>
        Every statue comes from an openly licensed source. Thank you to the museums and scanners who
        share them. To pick a statue yourself, pass its id to the Action's <code>statue</code> input
        or add <code>?statue=&lt;id&gt;</code> to the hosted URL.
      </p>
      {packs.map((pack) => (
        <section key={pack.id}>
          <h2>
            {pack.id} <small>{pack.version}</small>
          </h2>
          <table className="credits">
            <thead>
              <tr>
                <th>Statue</th>
                <th>Id</th>
                <th>Source</th>
                <th>License</th>
              </tr>
            </thead>
            <tbody>
              {pack.statues.map((statue) => (
                <tr key={statue.id}>
                  <td>{statue.name}</td>
                  <td>
                    <code>{statue.id}</code>
                  </td>
                  <td>
                    <a href={statue.url}>{statue.source}</a>
                  </td>
                  <td>{statue.license}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </>
  );
}
