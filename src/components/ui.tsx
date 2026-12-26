import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import type { Difficulty, Energy, Recall, Session, Topic } from '../types';
import { diffDays } from '../lib/dates';

/* ------------------------------------------------------------------ */
/* Copy, palettes & small pure helpers                                 */
/* ------------------------------------------------------------------ */

export const ENERGY_ORDER: readonly Energy[] = ['light', 'medium', 'deep'];

export const ENERGY_LABELS: Record<Energy, string> = {
  light: 'Light',
  medium: 'Medium',
  deep: 'Deep',
};

export const ENERGY_HINTS: Record<Energy, string> = {
  light: 'Gentle start, shorter sits',
  medium: 'Steady everyday pace',
  deep: 'Longer, deeper focus',
};

export const DIFFICULTY_LABELS = ['Easy', 'Moderate', 'Hard', 'Tough', 'Brutal'] as const;
export const CONFIDENCE_LABELS = ['Lost', 'Fuzzy', 'Okay', 'Confident', 'Solid'] as const;

export const RECALL_LABELS: Record<Recall, string> = {
  nailed: 'Nailed it',
  shaky: 'Shaky',
  again: 'Again',
};

export const RECALL_ORDER: readonly Recall[] = ['nailed', 'shaky', 'again'];

export const SUBJECT_SUGGESTIONS = [
  'DSA',
  'Operating Systems',
  'DBMS',
  'Computer Networks',
  'Mathematics',
  'Elective',
] as const;

/** Warm, print-inspired dot colours (cycled deterministically by subject). */
export const SUBJECT_COLORS = [
  '#3f7c5a',
  '#d0683f',
  '#c39334',
  '#4f7c8c',
  '#8c6a4a',
  '#7d8f4b',
  '#b4553f',
  '#586f9a',
] as const;

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function difficultyLabel(value: Difficulty): string {
  return DIFFICULTY_LABELS[value - 1];
}

export function confidenceLabel(value: Topic['confidence']): string {
  return CONFIDENCE_LABELS[value - 1];
}

/** Stable subject → colour map built in order of first appearance. */
export function buildSubjectColors(topics: Topic[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const topic of topics) {
    if (!map.has(topic.subject)) {
      map.set(topic.subject, SUBJECT_COLORS[map.size % SUBJECT_COLORS.length]);
    }
  }
  return map;
}

export function colorForSubject(subject: string, colors: Map<string, string>): string {
  const known = colors.get(subject);
  if (known) return known;
  let hash = 0;
  for (let i = 0; i < subject.length; i += 1) {
    hash = (hash * 31 + subject.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_COLORS[hash % SUBJECT_COLORS.length];
}

export function kindLabel(session: Session): string {
  if (session.kind === 'learn') return 'Learn';
  return session.pass === 0 ? 'Repair revisit' : 'Revisit';
}

export type KindTone = 'learn' | 'revisit' | 'repair';

export function kindTone(session: Session): KindTone {
  if (session.kind === 'learn') return 'learn';
  return session.pass === 0 ? 'repair' : 'revisit';
}

/** Short pass wording used in lists and library rows. */
export function passLabel(session: Session): string {
  if (session.kind === 'learn') return 'Learn';
  if (session.pass === 0) return 'Repair revisit';
  return `Revisit ${session.pass} of 4`;
}

/** Pass metadata for the hero card and plan rows. */
export function passMeta(session: Session): string {
  if (session.kind === 'learn') return 'Pass 1 of 4 · First learn';
  if (session.pass === 0) return 'Repair pass';
  return `Pass ${session.pass} of 4`;
}

/**
 * Per-topic revisit progress: completed core revisits (pass 1..3) against
 * the planned revisit count, falling back to 3 when nothing is planned yet.
 */
export function revisitProgress(
  topicId: string,
  sessions: Session[],
): { done: number; target: number; percent: number } {
  const revisits = sessions.filter(
    (session) => session.topicId === topicId && session.kind === 'revisit' && session.pass > 0,
  );
  const target = revisits.length > 0 ? Math.max(1, revisits.length) : 3;
  const done = revisits.filter((session) => session.completed).length;
  return { done, target, percent: Math.min(100, (done / target) * 100) };
}

/** The active-recall prompt shown before a check-in. */
export function recallPrompt(session: Session): string {
  if (session.kind === 'learn') return 'What are the three key ideas from this topic?';
  if (session.pass === 0) {
    return 'What tripped you up last time? Walk through it again from memory.';
  }
  if (session.pass >= 3) {
    return 'What did you get wrong last time — and what is it now?';
  }
  return 'Explain this topic from memory, without notes.';
}

export function sessionTimeRange(session: Session): string {
  const total = session.startMinute + session.duration;
  const hours = Math.floor(total / 60) % 24;
  const minutes = total % 60;
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${h12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

/** Greeting for the hour of day (0–11 morning, 12–16 afternoon, else evening). */
export function greetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function pluralize(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : (plural ?? `${singular}s`);
}

/** Relative exam countdown label such as "in 3 days", "Tomorrow" or "Exam passed". */
export function examCountdown(examDate: string, today: string): { text: string; daysLeft: number; passed: boolean; soon: boolean } {
  const daysLeft = diffDays(today, examDate);
  if (daysLeft < 0) return { text: 'Exam passed', daysLeft, passed: true, soon: false };
  if (daysLeft === 0) return { text: 'Exam today', daysLeft, passed: false, soon: true };
  if (daysLeft === 1) return { text: 'in 1 day', daysLeft, passed: false, soon: true };
  return { text: `in ${daysLeft} days`, daysLeft, passed: false, soon: daysLeft <= 7 };
}

/** Download text via a temporary anchor and revoke the object URL. */
export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/* ------------------------------------------------------------------ */
/* Presentational primitives                                           */
/* ------------------------------------------------------------------ */

export function BrandMark({ size = 42 }: { size?: number }) {
  return (
    <span
      className="brand-mark"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.3) }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 32 32" width={size * 0.62} height={size * 0.62} fill="none">
        <path
          d="M9 19.5V13a4 4 0 0 1 4-4h9.5"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M19 5.5 23 9l-4 3.5"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M23 12.5V19a4 4 0 0 1-4 4H9.5"
          stroke="#f3ede0"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M13 26.5 9 23l4-3.5"
          stroke="#f3ede0"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="brand-mark-dot" />
    </span>
  );
}

export function KindChip({ session, onDark = false }: { session: Session; onDark?: boolean }) {
  const tone = kindTone(session);
  return (
    <span className={cx('kind-chip', `kind-${tone}`, onDark && 'on-dark')}>
      <span className="kind-chip-dot" aria-hidden="true" />
      {kindLabel(session)}
    </span>
  );
}

export function RecallBadge({ recall }: { recall?: Recall }) {
  if (!recall) {
    return (
      <span className="recall-badge recall-none">
        <span className="recall-badge-dot" aria-hidden="true" />
        Logged
      </span>
    );
  }
  return (
    <span className={cx('recall-badge', `recall-${recall}`)}>
      <span className="recall-badge-dot" aria-hidden="true" />
      {RECALL_LABELS[recall]}
    </span>
  );
}

export function SubjectPill({
  subject,
  colors,
  onDark = false,
}: {
  subject: string;
  colors: Map<string, string>;
  onDark?: boolean;
}) {
  const color = colorForSubject(subject, colors);
  return (
    <span className={cx('subject-pill', onDark && 'on-dark')}>
      <span className="subject-dot" style={{ background: onDark ? '#f0c9b4' : color }} aria-hidden="true" />
      {subject}
    </span>
  );
}

export function ProgressBar({
  value,
  tone = 'forest',
  label,
}: {
  /** 0..100 */
  value: number;
  tone?: 'forest' | 'terracotta' | 'sage';
  label: string;
}) {
  const width = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      className={cx('progress', `progress-${tone}`)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={width}
    >
      <span className="progress-fill" style={{ width: `${width}%` }} />
    </div>
  );
}

export function Meter({
  label,
  value,
  tone = 'terra',
}: {
  label: string;
  /** 1..5 */
  value: number;
  tone?: 'terra' | 'forest';
}) {
  return (
    <div className="meter-row">
      <span className="meter-label">{label}</span>
      <span
        className={cx('meter-dots', `meter-${tone}`)}
        role="img"
        aria-label={`${label}: ${value} of 5`}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={cx('meter-dot', n <= value && 'is-on')} aria-hidden="true" />
        ))}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal                                                               */
/* ------------------------------------------------------------------ */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface ModalProps {
  labelledBy: string;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  children: ReactNode;
}

/**
 * Accessible dialog rendered in a portal: labelled, modal, closes on Escape or
 * backdrop press, moves focus inside on open and restores it on close.
 */
export function Modal({ labelledBy, onClose, size = 'md', className, children }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (panel) {
      const target =
        panel.querySelector<HTMLElement>('[data-autofocus]') ??
        panel.querySelector<HTMLElement>(FOCUSABLE) ??
        panel;
      target.focus({ preventScroll: true });
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const nodes = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getAttribute('aria-hidden') !== 'true',
      );
      if (nodes.length === 0) {
        event.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || active === panel || !(active instanceof Node) || !panel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !(active instanceof Node) || !panel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.body.style.overflow = previousOverflow;
      if (previous && document.contains(previous)) {
        previous.focus({ preventScroll: true });
      }
    };
  }, []);

  return createPortal(
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        className={cx('modal-panel', `modal-${size}`, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function ModalCloseButton({
  label,
  onClose,
}: {
  label: string;
  onClose: () => void;
}) {
  return (
    <button type="button" className="icon-btn modal-close" aria-label={label} onClick={onClose}>
      <X size={18} aria-hidden="true" />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Toast                                                               */
/* ------------------------------------------------------------------ */

export function Toast({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  const dismissRef = useRef(onDismiss);
  useEffect(() => {
    dismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    const id = window.setTimeout(() => dismissRef.current(), 4000);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div className="toast" role="status" aria-live="polite">
      <span className="toast-icon" aria-hidden="true">
        <Check size={13} strokeWidth={3.2} />
      </span>
      <span className="toast-text">{message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
