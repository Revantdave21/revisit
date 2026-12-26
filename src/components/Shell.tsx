import type { ReactNode } from 'react';
import {
  BookOpen,
  CalendarDays,
  LibraryBig,
  Settings,
  ShieldCheck,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import type { Topic, View } from '../types';
import { diffDays, formatLongDate } from '../lib/dates';
import { BrandMark, cx } from './ui';

interface NavItem {
  id: View;
  label: string;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'today', label: 'Today', icon: Sun },
  { id: 'plan', label: 'Plan', icon: CalendarDays },
  { id: 'topics', label: 'Topics', icon: BookOpen },
  { id: 'library', label: 'Library', icon: LibraryBig },
];

interface ShellProps {
  view: View;
  today: string;
  nextExam: Topic | null;
  onNavigate: (view: View) => void;
  onOpenSettings: () => void;
  children: ReactNode;
}

export function Shell({ view, today, nextExam, onNavigate, onOpenSettings, children }: ShellProps) {
  const examDays = nextExam ? diffDays(today, nextExam.examDate) : 0;

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>

      <aside className="sidebar" aria-label="Revisit sidebar">
        <button
          type="button"
          className="brand brand-button"
          onClick={() => onNavigate('today')}
          aria-label="Revisit — go to Today"
        >
          <BrandMark size={42} />
          <span className="brand-copy">
            <span className="brand-name">Revisit</span>
            <span className="brand-kicker">exam planner</span>
          </span>
        </button>

        <nav className="side-nav" aria-label="Primary">
          <span className="side-label">Study</span>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={cx('side-link', active && 'is-active')}
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
              >
                <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
                <span>{item.label}</span>
                {active && <span className="side-link-pip" aria-hidden="true" />}
              </button>
            );
          })}
        </nav>

        <div className="side-spacer" />

        <section className="side-exam" aria-label="Next exam">
          <span className="side-eyebrow">Next exam</span>
          {nextExam ? (
            <>
              <span className="side-exam-subject">{nextExam.subject}</span>
              <p className="side-exam-name">{nextExam.name}</p>
              <div className="side-exam-count">
                <span className="side-exam-number">{examDays}</span>
                <span className="side-exam-unit">
                  {examDays === 1 ? 'day' : 'days'} to go
                </span>
              </div>
              <span className="side-exam-date">{formatLongDate(nextExam.examDate)}</span>
            </>
          ) : (
            <p className="side-exam-empty">No exam on the horizon.</p>
          )}
        </section>

        <div className="side-footer">
          <p className="side-footer-note">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>Local-first. Your data stays in this browser.</span>
          </p>
          <button type="button" className="side-link side-settings" onClick={onOpenSettings}>
            <Settings size={19} strokeWidth={1.9} aria-hidden="true" />
            <span>Settings</span>
          </button>
        </div>
      </aside>

      <header className="mobile-top">
        <button
          type="button"
          className="brand brand-button"
          onClick={() => onNavigate('today')}
          aria-label="Revisit — go to Today"
        >
          <BrandMark size={36} />
          <span className="brand-copy">
            <span className="brand-name">Revisit</span>
            <span className="brand-kicker">exam planner</span>
          </span>
        </button>
        <button
          type="button"
          className="icon-btn mobile-gear"
          aria-label="Open settings"
          onClick={onOpenSettings}
        >
          <Settings size={20} aria-hidden="true" />
        </button>
      </header>

      <main className="app-main" id="main-content" tabIndex={-1}>
        <div className="app-content">{children}</div>
      </main>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={cx('bottom-nav-item', active && 'is-active')}
              aria-current={active ? 'page' : undefined}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button type="button" className="bottom-nav-item" onClick={onOpenSettings}>
          <Settings size={20} strokeWidth={1.8} aria-hidden="true" />
          <span>Settings</span>
        </button>
      </nav>
    </div>
  );
}
