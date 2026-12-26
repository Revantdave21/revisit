import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  NotebookPen,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer as TimerIcon,
} from 'lucide-react';
import type { Recall, Session, Topic } from '../types';
import {
  KindChip,
  Modal,
  ModalCloseButton,
  SubjectPill,
  cx,
  passMeta,
  recallPrompt,
} from './ui';

export interface CheckInResult {
  sessionId: string;
  recall: Recall;
  minutes: number;
}

interface CheckInModalProps {
  session: Session;
  topic: Topic;
  subjectColors: Map<string, string>;
  onClose: () => void;
  onSubmit: (result: CheckInResult) => void;
}

const TOTAL_SECONDS = 60;
const RING_RADIUS = 52;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type TimerState = 'idle' | 'running' | 'paused' | 'done';
type Step = 'recall' | 'rate';

interface Choice {
  value: Recall;
  label: string;
  description: string;
  icon: typeof CircleCheck;
}

const CHOICES: readonly Choice[] = [
  {
    value: 'nailed',
    label: 'Nailed it',
    description: 'Explained it cleanly, no notes',
    icon: CircleCheck,
  },
  {
    value: 'shaky',
    label: 'Shaky',
    description: 'Got there, but needed hints',
    icon: CircleAlert,
  },
  {
    value: 'again',
    label: 'Again',
    description: 'Blank \u2014 I need another look',
    icon: RotateCcw,
  },
];

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.min(TOTAL_SECONDS, totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function CheckInModal({
  session,
  topic,
  subjectColors,
  onClose,
  onSubmit,
}: CheckInModalProps) {
  const uid = useId();
  const [step, setStep] = useState<Step>('recall');
  const [secondsLeft, setSecondsLeft] = useState(TOTAL_SECONDS);
  const [timerState, setTimerState] = useState<TimerState>('idle');
  const [timerMessage, setTimerMessage] = useState('');
  const [draft, setDraft] = useState('');
  const [recall, setRecall] = useState<Recall | null>(null);
  const [minutesInput, setMinutesInput] = useState(
    String(Math.min(180, Math.max(1, Math.round(session.duration)))),
  );
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  const prompt = recallPrompt(session);
  const defaultMinutes = Math.min(180, Math.max(1, Math.round(session.duration)));

  /* Countdown: tick once a second while running. */
  useEffect(() => {
    if (timerState !== 'running') return;
    const id = window.setInterval(() => {
      setSecondsLeft((previous) => Math.max(0, previous - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerState]);

  /* Mark the timer finished when it reaches zero. */
  useEffect(() => {
    if (timerState === 'running' && secondsLeft === 0) {
      setTimerState('done');
      setTimerMessage("Time's up. Rate your recall whenever you're ready.");
    }
  }, [timerState, secondsLeft]);

  /* Move focus to the new step heading when switching steps. */
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [step]);

  const startTimer = () => {
    if (timerState === 'done') return;
    setTimerState('running');
    setTimerMessage('Recall timer running.');
  };

  const pauseTimer = () => {
    setTimerState('paused');
    setTimerMessage('Recall timer paused.');
  };

  const resetTimer = () => {
    setSecondsLeft(TOTAL_SECONDS);
    setTimerState('idle');
    setTimerMessage('Recall timer reset.');
  };

  const goToRate = () => {
    if (timerState === 'running') setTimerState('paused');
    setStep('rate');
  };

  const goBack = () => setStep('recall');

  const parsedMinutes = Number(minutesInput);
  const minutesValid =
    minutesInput.trim() !== '' &&
    Number.isFinite(parsedMinutes) &&
    Number.isInteger(parsedMinutes) &&
    parsedMinutes >= 1 &&
    parsedMinutes <= 180;
  const safeMinutes = minutesValid ? parsedMinutes : defaultMinutes;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!recall || !minutesValid) return;
    onSubmit({ sessionId: session.id, recall, minutes: safeMinutes });
  };

  const progress = secondsLeft / TOTAL_SECONDS;
  const dashOffset = RING_CIRCUMFERENCE * (1 - progress);

  return (
    <Modal labelledBy={`${uid}-title`} onClose={onClose} size="md" className="checkin-modal">
      <div className="modal-head checkin-head">
        <div className="checkin-head-copy">
          <p className="eyebrow">Recall check-in</p>
          <h2 id={`${uid}-title`} className="checkin-topic">
            {topic.name}
          </h2>
          <div className="checkin-tags">
            <KindChip session={session} />
            <span className="muted-small">{passMeta(session)}</span>
            <SubjectPill subject={topic.subject} colors={subjectColors} />
          </div>
        </div>
        <ModalCloseButton label="Close recall check-in" onClose={onClose} />
      </div>

      <div className="checkin-steps" aria-hidden="true">
        <span className={cx('checkin-step-dot', step === 'recall' && 'is-active')}>
          <span className="checkin-step-num">1</span>
          Recall
        </span>
        <span className={cx('checkin-step-line', step === 'rate' && 'is-done')} />
        <span className={cx('checkin-step-dot', step === 'rate' && 'is-active')}>
          <span className="checkin-step-num">2</span>
          Rate it
        </span>
      </div>

      {step === 'recall' ? (
        <div className="modal-body checkin-body">
          <h3
            id={`${uid}-step-title`}
            ref={stepHeadingRef}
            tabIndex={-1}
            className="checkin-title"
          >
            Recall, don&rsquo;t reread.
          </h3>
          <p className="checkin-sub">
            Close your notes, look away from the page and pull it from memory. When you&rsquo;re
            done, rate how it came back &mdash; that&rsquo;s what reshapes your plan.
          </p>

          <div className="checkin-prompt">
            <span className="checkin-prompt-mark" aria-hidden="true">
              <Sparkles size={18} />
            </span>
            <div>
              <span className="checkin-prompt-label">Your prompt</span>
              <p className="checkin-prompt-text">{prompt}</p>
            </div>
          </div>

          <div className="checkin-timer">
            <div className="timer-ring-wrap">
              <svg className="timer-ring" viewBox="0 0 120 120" aria-hidden="true">
                <circle className="timer-ring-track" cx="60" cy="60" r={RING_RADIUS} />
                <circle
                  className={cx('timer-ring-fill', timerState === 'done' && 'is-done')}
                  cx="60"
                  cy="60"
                  r={RING_RADIUS}
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={dashOffset}
                />
              </svg>
              <div className="timer-ring-center">
                <span className="timer-digits" role="timer" aria-label="Seconds remaining">
                  {formatClock(secondsLeft)}
                </span>
                <span className="timer-ring-caption">
                  {timerState === 'done'
                    ? 'Time'
                    : timerState === 'running'
                      ? 'Focusing'
                      : timerState === 'paused'
                        ? 'Paused'
                        : '60-second timer'}
                </span>
              </div>
            </div>

            <div className="timer-controls">
              <span className="timer-controls-label">
                <TimerIcon size={15} aria-hidden="true" />
                {timerState === 'done'
                  ? 'Time is up — rate your recall below.'
                  : 'One focused minute of retrieval. Skip it if you\u2019d rather not wait.'}
              </span>
              <div className="timer-buttons">
                {timerState === 'idle' && (
                  <button
                    type="button"
                    className="btn btn-forest"
                    onClick={startTimer}
                    data-autofocus
                  >
                    <Play size={15} fill="currentColor" aria-hidden="true" />
                    Start timer
                  </button>
                )}
                {timerState === 'running' && (
                  <>
                    <button type="button" className="btn btn-soft" onClick={pauseTimer}>
                      <Pause size={15} fill="currentColor" aria-hidden="true" />
                      Pause
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={resetTimer}>
                      <RotateCcw size={14} aria-hidden="true" />
                      Reset
                    </button>
                  </>
                )}
                {timerState === 'paused' && (
                  <>
                    <button type="button" className="btn btn-forest" onClick={startTimer}>
                      <Play size={15} fill="currentColor" aria-hidden="true" />
                      Resume
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={resetTimer}>
                      <RotateCcw size={14} aria-hidden="true" />
                      Reset
                    </button>
                  </>
                )}
                {timerState === 'done' && (
                  <button type="button" className="btn btn-soft" onClick={resetTimer}>
                    <RotateCcw size={14} aria-hidden="true" />
                    Reset
                  </button>
                )}
              </div>
              <span className="sr-only" role="status" aria-live="polite">
                {timerMessage}
              </span>
            </div>
          </div>

          <div className="field checkin-dump">
            <label className="field-label" htmlFor={`${uid}-dump`}>
              <NotebookPen size={15} aria-hidden="true" />
              Quick brain-dump (optional, stays in this tab)
            </label>
            <textarea
              id={`${uid}-dump`}
              className="text-area"
              rows={3}
              value={draft}
              maxLength={800}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Jot the first few ideas that surface — formulas, headings, a rough sketch in words."
            />
            <p className="field-hint">
              Private to this check-in. It is never saved and disappears when this window closes.
            </p>
          </div>
        </div>
      ) : (
        <form className="modal-form" onSubmit={handleSubmit} noValidate>
          <div className="modal-body checkin-body">
            <h3
              id={`${uid}-step-title`}
              ref={stepHeadingRef}
              tabIndex={-1}
              className="checkin-title"
            >
              How did it come back?
            </h3>
            <p className="checkin-sub">
              Be honest &mdash; a shaky answer is useful data. Revisit adds a repair sitting where
              you need it.
            </p>

            <div className="recall-choices" role="group" aria-label="Rate your recall">
              {CHOICES.map((choice) => {
                const Icon = choice.icon;
                const selected = recall === choice.value;
                return (
                  <button
                    key={choice.value}
                    type="button"
                    className={cx('recall-choice', `choice-${choice.value}`, selected && 'is-selected')}
                    aria-pressed={selected}
                    onClick={() => setRecall(choice.value)}
                  >
                    <span className="recall-choice-icon" aria-hidden="true">
                      <Icon size={24} strokeWidth={1.9} />
                    </span>
                    <span className="recall-choice-copy">
                      <span className="recall-choice-label">{choice.label}</span>
                      <span className="recall-choice-desc">{choice.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="repair-note-slot" aria-live="polite">
              {recall && recall !== 'nailed' && (
                <p className="repair-note">
                  <Sparkles size={15} aria-hidden="true" />
                  <span>
                    We&rsquo;ll add a repair revisit:{' '}
                    <strong>1 day after &lsquo;Again&rsquo;, 2 days after &lsquo;Shaky&rsquo;.</strong>
                  </span>
                </p>
              )}
              {recall === 'nailed' && (
                <p className="repair-note repair-note-clear">
                  <CircleCheck size={15} aria-hidden="true" />
                  <span>Clean retrieval. Your confidence ticks up and no repair is needed.</span>
                </p>
              )}
            </div>

            <div className="field checkin-minutes">
              <label className="field-label" htmlFor={`${uid}-minutes`}>
                Minutes actually spent
              </label>
              <div className="minutes-row">
                <input
                  id={`${uid}-minutes`}
                  className={cx('text-input minutes-input', !minutesValid && 'has-error')}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={180}
                  step={1}
                  value={minutesInput}
                  onChange={(event) => setMinutesInput(event.target.value)}
                  aria-invalid={minutesValid ? undefined : true}
                  aria-describedby={`${uid}-minutes-hint`}
                />
                <div className="minutes-presets" role="group" aria-label="Quick minute presets">
                  {[10, 15, 25, 35].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={cx('minutes-preset', parsedMinutes === value && 'is-active')}
                      aria-pressed={parsedMinutes === value}
                      onClick={() => setMinutesInput(String(value))}
                    >
                      {value}m
                    </button>
                  ))}
                </div>
              </div>
              <p
                id={`${uid}-minutes-hint`}
                className={cx('field-hint', !minutesValid && 'is-error')}
              >
                {minutesValid
                  ? `Planned ${defaultMinutes} min. Whole minutes between 1 and 180.`
                  : 'Enter whole minutes between 1 and 180.'}
              </p>
            </div>
          </div>

          <div className="modal-foot checkin-foot">
            <button type="button" className="btn btn-ghost" onClick={goBack}>
              <ArrowLeft size={16} aria-hidden="true" />
              Back
            </button>
            <button
              type="submit"
              className="btn btn-terracotta"
              disabled={!recall || !minutesValid}
            >
              Log recall
            </button>
          </div>
        </form>
      )}

      {step === 'recall' && (
        <div className="modal-foot checkin-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Not now
          </button>
          <div className="checkin-foot-right">
            {timerState !== 'done' && timerState !== 'idle' && (
              <button type="button" className="btn btn-ghost" onClick={goToRate}>
                Skip timer
              </button>
            )}
            <button type="button" className="btn btn-terracotta" onClick={goToRate}>
              I&rsquo;m ready to rate my recall
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
