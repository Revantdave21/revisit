import { ArrowRight, BadgeCheck, Layers, Repeat2, ShieldCheck } from 'lucide-react';
import { formatLongDate, todayId } from '../lib/dates';
import { BrandMark } from './ui';

interface WelcomeProps {
  onTrySample: () => void;
  onStartFresh: () => void;
}

const VALUE_PROPS = [
  {
    icon: Repeat2,
    title: 'Spaced revisits',
    body: 'Three revisits timed to your difficulty and confidence, landing before the forgetting curve wins.',
  },
  {
    icon: Layers,
    title: 'Interleaved by subject',
    body: 'Sittings mix subjects on purpose, so every session asks your brain to retrieve, not just repeat.',
  },
  {
    icon: ShieldCheck,
    title: '100% local',
    body: 'Your topics, check-ins and plan stay in this browser. No account, no cloud, export a backup any time.',
  },
] as const;

export function Welcome({ onTrySample, onStartFresh }: WelcomeProps) {
  const today = todayId();

  return (
    <div className="welcome">
      <div className="welcome-grain" aria-hidden="true" />

      <header className="welcome-top">
        <div className="brand">
          <BrandMark size={42} />
          <div className="brand-copy">
            <span className="brand-name">Revisit</span>
            <span className="brand-kicker">exam planner</span>
          </div>
        </div>
        <span className="welcome-date">{formatLongDate(today)}</span>
      </header>

      <main className="welcome-main">
        <section className="welcome-hero" aria-labelledby="welcome-title">
          <p className="welcome-eyebrow">
            <span className="welcome-eyebrow-line" aria-hidden="true" />
            Spaced recall, planned around real life
          </p>
          <h1 id="welcome-title" className="welcome-title">
            Study it once.
            <br />
            <em>Revisit it right.</em>
          </h1>
          <p className="welcome-lede">
            Revisit turns your syllabus into a calm day-by-day plan of short active-recall sittings,
            spaced just before you would forget and interleaved across subjects. After each
            sixty-second check-in it reads how recall actually went and quietly reshuffles what
            comes next.
          </p>
          <div className="welcome-actions">
            <button type="button" className="btn btn-terracotta btn-lg" onClick={onTrySample}>
              Try a sample plan
              <ArrowRight size={18} aria-hidden="true" />
            </button>
            <button type="button" className="btn btn-outline btn-lg" onClick={onStartFresh}>
              Start fresh
            </button>
          </div>
          <p className="welcome-footnote">
            <ShieldCheck size={15} aria-hidden="true" />
            No account. No cloud. Everything stays in this browser.
          </p>
        </section>

        <aside className="welcome-visual" aria-hidden="true">
          <div className="welcome-sheet-back welcome-sheet-back-b" />
          <div className="welcome-sheet-back welcome-sheet-back-a" />
          <div className="welcome-sheet">
            <div className="welcome-sheet-head">
              <span className="welcome-sheet-tab">This week&apos;s rhythm</span>
              <span className="welcome-sheet-mark">No. 04</span>
            </div>
            <div className="welcome-sheet-rows">
              <div className="welcome-sheet-row">
                <span className="welcome-sheet-time">09:00</span>
                <span className="welcome-sheet-body">
                  <strong>Operating Systems</strong>
                  <small>Learn &middot; 25 min</small>
                </span>
                <span className="kind-chip kind-learn">
                  <span className="kind-chip-dot" />
                  Learn
                </span>
              </div>
              <div className="welcome-sheet-row">
                <span className="welcome-sheet-time">09:30</span>
                <span className="welcome-sheet-body">
                  <strong>Database Normalisation</strong>
                  <small>Revisit 2 of 4 &middot; 25 min</small>
                </span>
                <span className="kind-chip kind-revisit">
                  <span className="kind-chip-dot" />
                  Revisit
                </span>
              </div>
              <div className="welcome-sheet-row">
                <span className="welcome-sheet-time">10:00</span>
                <span className="welcome-sheet-body">
                  <strong>Graph Traversals</strong>
                  <small>Repair revisit &middot; 25 min</small>
                </span>
                <span className="kind-chip kind-repair">
                  <span className="kind-chip-dot" />
                  Repair
                </span>
              </div>
            </div>
            <div className="welcome-sheet-rule" />
            <div className="welcome-sheet-check">
              <span className="welcome-sheet-check-label">After the check-in</span>
              <div className="welcome-sheet-scores">
                <span className="recall-badge recall-nailed">
                  <span className="recall-badge-dot" />
                  Nailed it
                </span>
                <span className="recall-badge recall-shaky">
                  <span className="recall-badge-dot" />
                  Shaky
                </span>
                <span className="recall-badge recall-again">
                  <span className="recall-badge-dot" />
                  Again
                </span>
              </div>
            </div>
            <p className="welcome-sheet-quote">
              &ldquo;Memory grows stronger every time you pull something out &mdash; not every time
              you read it again.&rdquo;
            </p>
          </div>
          <div className="welcome-seal">
            <BadgeCheck size={18} />
            <span>Recall first, notes later</span>
          </div>
        </aside>
      </main>

      <section className="welcome-props" aria-label="Why Revisit">
        {VALUE_PROPS.map((prop, index) => {
          const Icon = prop.icon;
          return (
            <article className="welcome-prop" key={prop.title}>
              <div className="welcome-prop-top">
                <span className="welcome-prop-icon" aria-hidden="true">
                  <Icon size={19} />
                </span>
                <span className="welcome-prop-index">0{index + 1}</span>
              </div>
              <h2>{prop.title}</h2>
              <p>{prop.body}</p>
            </article>
          );
        })}
      </section>

      <footer className="welcome-footer">
        <span>Revisit</span>
        <span aria-hidden="true">/</span>
        <span>Study it once. Revisit it right.</span>
      </footer>
    </div>
  );
}
