import { Install } from '../components/install';
import { Preview } from '../components/preview';

const FAQ = [
  {
    question: 'How is my statue chosen?',
    answer:
      'From how you contribute between January and March: steady, in sprints, mostly at weekends, or quietly. Each statue suits some of those styles, and the pick never changes mid-year. Until about April every statue in a family shows the same rough-out, so the reveal stays a surprise. You can also choose one yourself.',
  },
  {
    question: 'How fast does it carve?',
    answer:
      'The calendar sets the pace: progress can never run ahead of the year. Your own activity, compared with your typical month, decides how close to that pace you stay. Quiet months can be caught up later, and in December everyone gets a finished statue; how active you were decides whether it is rough, worked or polished.',
  },
  {
    question: 'My image hasn’t updated.',
    answer:
      'GitHub caches README images through its camo proxy, so changes can take a while to appear. The statue itself only changes once a day.',
  },
  {
    question: 'The Action stopped running.',
    answer:
      'GitHub disables scheduled workflows in public repositories after 60 days without activity. Re-enable it in your repository’s Actions tab; the daily run usually keeps it active.',
  },
  {
    question: 'Are private contributions counted?',
    answer:
      'The hosted URL only sees public contributions. With the Action, pass a personal access token as github_token to include private ones.',
  },
];

export default function Home() {
  return (
    <>
      <header className="hero">
        {/* A plain img keeps the GIF animated; next/image would add nothing for it. */}
        <img
          src="/hero.gif"
          alt="A marble block carved, stage by stage, into a bust"
          width={300}
          height={300}
        />
        <h1>Your year, carved in marble</h1>
        <p>
          GitHub Carved turns your contributions into a marble bust. The block is carved a little
          more each month, and in December the finished statue is revealed with your year in review.
        </p>
      </header>
      <Preview />
      <Install />
      <section aria-labelledby="faq-title">
        <h2 id="faq-title">Questions</h2>
        <dl className="faq">
          {FAQ.map(({ question, answer }) => (
            <div key={question}>
              <dt>{question}</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
