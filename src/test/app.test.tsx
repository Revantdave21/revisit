import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { addDays, todayId } from '../lib/dates';
import { generateSchedule } from '../lib/engine';
import { createEmptyState } from '../lib/sampleData';
import type { AppState, Session, Topic } from '../types';

const STORAGE_KEY = 'revisit:v1';
const UI_KEY = 'revisit:ui';

afterEach(() => {
  vi.restoreAllMocks();
});

/* ------------------------------------------------------------------ */
/* Seeding + query helpers (never touch production code)              */
/* ------------------------------------------------------------------ */

function makeTopic(today: string, overrides: Partial<Topic> = {}): Topic {
  return {
    id: 'topic_test',
    name: 'Page replacement',
    subject: 'Operating Systems',
    examDate: addDays(today, 12),
    difficulty: 3,
    confidence: 3,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

interface SeedOptions {
  topics?: Topic[];
  sessions?: Session[];
  checkIns?: AppState['checkIns'];
  name?: string;
  dailyMinutes?: number;
  studyDays?: number[];
}

/**
 * Build a complete, valid plan for "today" and run the real scheduler so
 * tests never depend on the wall clock or on a hand-written session layout.
 * Every weekday is a study day here so a first sitting always lands today.
 */
function makeSeededState(today: string, options: SeedOptions = {}): AppState {
  const empty = createEmptyState(today, options.name ?? 'Revant');
  const base: AppState = {
    ...empty,
    settings: {
      ...empty.settings,
      dailyMinutes: options.dailyMinutes ?? 90,
      studyDays: options.studyDays ?? [0, 1, 2, 3, 4, 5, 6],
    },
    topics: options.topics ?? [makeTopic(today)],
    sessions: options.sessions ?? [],
    checkIns: options.checkIns ?? [],
  };
  return {
    ...base,
    sessions: generateSchedule({
      topics: base.topics,
      sessions: base.sessions,
      checkIns: base.checkIns,
      today,
      energy: 'medium',
      settings: base.settings,
    }),
  };
}

function seed(state: AppState): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function stored(): AppState {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) throw new Error('expected a saved plan in localStorage');
  return JSON.parse(raw) as AppState;
}

function primaryNav() {
  return within(screen.getByRole('navigation', { name: 'Primary' }));
}

type User = ReturnType<typeof userEvent.setup>;

async function openSettings(user: User) {
  const sidebar = screen.getByLabelText('Revisit sidebar');
  await user.click(within(sidebar).getByRole('button', { name: /settings/i }));
  return screen.getByRole('dialog', { name: /your study rhythm/i });
}

/** Start a recall check-in from the hero card and advance to the rating step. */
async function openRatingStep(user: User, topicName: string) {
  const hero = await screen.findByRole('region', { name: topicName });
  await user.click(within(hero).getByRole('button', { name: /start recall/i }));
  const dialog = screen.getByRole('dialog', { name: topicName });
  await user.click(within(dialog).getByRole('button', { name: /ready to rate my recall/i }));
  return dialog;
}

/* ------------------------------------------------------------------ */
/* Welcome + persistence                                               */
/* ------------------------------------------------------------------ */

describe('Revisit app integration', () => {
  it('shows the Welcome hero and loads a sample plan from "Try a sample plan"', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: /study it once\..*revisit it right/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try a sample plan/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /start fresh/i })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();

    await user.click(screen.getByRole('button', { name: /try a sample plan/i }));

    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: /make it\s*stick/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/sample plan loaded/i)).toBeInTheDocument();

    const saved = stored();
    expect(saved.topics.length).toBeGreaterThanOrEqual(3);
    expect(saved.sessions.length).toBeGreaterThan(0);
    expect(saved.settings.name.length).toBeGreaterThan(0);
  });

  it('"Start fresh" creates and persists an empty plan that survives a remount', async () => {
    const user = userEvent.setup();
    const first = render(<App />);
    await user.click(screen.getByRole('button', { name: /start fresh/i }));

    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: /your plan starts with\s*one topic/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/fresh notebook ready/i)).toBeInTheDocument();

    const saved = stored();
    expect(saved.topics).toEqual([]);
    expect(saved.sessions).toEqual([]);
    expect(saved.version).toBe(1);

    // The empty-state call to action opens the Add topic dialog, Cancel closes it.
    await user.click(screen.getByRole('button', { name: /add your first topic/i }));
    const dialog = screen.getByRole('dialog', { name: /what are you studying/i });
    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    first.unmount();
    render(<App />);
    expect(
      await screen.findByRole('heading', {
        level: 2,
        name: /your plan starts with\s*one topic/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('rehydrates a saved plan and its schedule after an unmount/remount', async () => {
    const today = todayId();
    const topic = makeTopic(today, {
      name: 'TCP handshake',
      subject: 'Computer Networks',
    });
    seed(makeSeededState(today, { topics: [topic] }));

    const first = render(<App />);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'TCP handshake' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Revisit sidebar')).toBeInTheDocument();
    const before = stored();
    expect(before.topics.map((item) => item.id)).toEqual([topic.id]);
    expect(before.sessions.length).toBeGreaterThan(0);

    first.unmount();
    render(<App />);

    expect(
      await screen.findByRole('heading', { level: 2, name: 'TCP handshake' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
    expect(stored().sessions.length).toBe(before.sessions.length);
  });

  it('changes energy mode from the hero, replans blocks, persists the choice and restores it after remount', async () => {
    const today = todayId();
    seed(makeSeededState(today, { topics: [makeTopic(today, { name: 'Process sync' })] }));
    const user = userEvent.setup();
    const first = render(<App />);

    const energyGroup = await screen.findByRole('group', { name: /energy mode/i });
    const medium = within(energyGroup).getByRole('button', { name: 'Medium' });
    const deep = within(energyGroup).getByRole('button', { name: 'Deep' });
    expect(medium).toHaveAttribute('aria-pressed', 'true');

    await user.click(deep);
    expect(deep).toHaveAttribute('aria-pressed', 'true');
    expect(medium).toHaveAttribute('aria-pressed', 'false');
    expect(JSON.parse(window.localStorage.getItem(UI_KEY) ?? '{}')).toMatchObject({
      energy: 'deep',
    });

    await waitFor(() => {
      const incomplete = stored().sessions.filter((session) => !session.completed);
      expect(incomplete.length).toBeGreaterThan(0);
      // "Deep" energy plans 35-minute blocks instead of 25.
      expect(incomplete.every((session) => session.duration === 35)).toBe(true);
    });

    first.unmount();
    render(<App />);
    const restoredGroup = await screen.findByRole('group', { name: /energy mode/i });
    expect(
      within(restoredGroup).getByRole('button', { name: 'Deep' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  /* ---------------------------------------------------------------- */
  /* Recall check-in                                                   */
  /* ---------------------------------------------------------------- */

  it('completes a nailed recall check-in: two steps, minutes, toast, saved session and confidence bump', async () => {
    const today = todayId();
    const topic = makeTopic(today, { name: 'B+ trees', confidence: 3 });
    seed(makeSeededState(today, { topics: [topic] }));
    const user = userEvent.setup();
    render(<App />);

    const hero = await screen.findByRole('region', { name: 'B+ trees' });
    await user.click(within(hero).getByRole('button', { name: /start recall/i }));

    const dialog = screen.getByRole('dialog', { name: 'B+ trees' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    // Step 1: prompt, countdown timer, private brain-dump and the step CTA.
    expect(
      within(dialog).getByRole('heading', { name: /recall, don.t reread/i }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('timer', { name: /seconds remaining/i }),
    ).toHaveTextContent('01:00');
    expect(within(dialog).getByText(/key ideas from this topic/i)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/quick brain-dump/i)).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole('button', { name: /ready to rate my recall/i }),
    );

    // Step 2: choose a recall rating, review the repair note, set minutes.
    expect(
      within(dialog).getByRole('heading', { name: /how did it come back/i }),
    ).toBeInTheDocument();
    const recallGroup = within(dialog).getByRole('group', { name: /rate your recall/i });
    const nailed = within(recallGroup).getByRole('button', { name: /^nailed it/i });
    await user.click(nailed);
    expect(nailed).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByText(/no repair is needed/i)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/minutes actually spent/i), {
      target: { value: '18' },
    });
    await user.click(within(dialog).getByRole('button', { name: /log recall/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/logged — no repair needed/i);
    expect(screen.getByRole('status')).toHaveTextContent(/no repair needed/i);

    const saved = stored();
    expect(saved.checkIns).toEqual([]);
    const completed = saved.sessions.filter((session) => session.completed);
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({
      topicId: topic.id,
      recall: 'nailed',
      actualMinutes: 18,
    });
    expect(completed[0].completedAt).toBeTruthy();
    expect(saved.topics.find((item) => item.id === topic.id)?.confidence).toBe(4);
    // No repair session was scheduled for a clean recall.
    expect(saved.sessions.some((session) => session.repairFor !== undefined)).toBe(false);
    expect(saved.sessions.some((session) => session.id.startsWith('ses_repair_'))).toBe(false);
  });

  it('logs a shaky recall, schedules repair revisit at least 2 days out and decrements confidence', async () => {
    const today = todayId();
    const examDate = addDays(today, 12);
    const topic = makeTopic(today, { name: 'Deadlock detection', examDate, confidence: 4 });
    seed(makeSeededState(today, { topics: [topic] }));
    const user = userEvent.setup();
    render(<App />);

    const dialog = await openRatingStep(user, 'Deadlock detection');
    const recallGroup = within(dialog).getByRole('group', { name: /rate your recall/i });
    await user.click(within(recallGroup).getByRole('button', { name: /^shaky/i }));

    // The repair note explains what will happen before committing.
    expect(within(dialog).getByText(/repair revisit/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/2 days after .shaky./i)).toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/minutes actually spent/i), {
      target: { value: '15' },
    });
    await user.click(within(dialog).getByRole('button', { name: /log recall/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/repair revisit added for/i);

    const saved = stored();
    expect(saved.checkIns).toHaveLength(1);
    const checkIn = saved.checkIns[0];
    expect(checkIn).toMatchObject({
      topicId: topic.id,
      date: today,
      recall: 'shaky',
      minutes: 15,
    });
    expect(checkIn.id).toMatch(/^chk_/);

    const repair = saved.sessions.find((session) => session.id === `ses_repair_${checkIn.id}`);
    expect(repair).toBeDefined();
    expect(repair).toMatchObject({
      topicId: topic.id,
      kind: 'revisit',
      repairFor: checkIn.id,
      pass: 0,
      completed: false,
    });
    // Repair is due 2 days after "Shaky" and never lands after the exam.
    expect(repair!.date >= addDays(today, 2)).toBe(true);
    expect(repair!.date <= examDate).toBe(true);

    expect(saved.topics.find((item) => item.id === topic.id)?.confidence).toBe(3);
    const completed = saved.sessions.filter((session) => session.completed);
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({ topicId: topic.id, recall: 'shaky', actualMinutes: 15 });
  });

  it('logs an "Again" recall with a next-day repair revisit and clamps confidence at 1', async () => {
    const today = todayId();
    const examDate = addDays(today, 12);
    const topic = makeTopic(today, { name: 'Virtual memory', examDate, confidence: 2 });
    seed(makeSeededState(today, { topics: [topic] }));
    const user = userEvent.setup();
    render(<App />);

    const dialog = await openRatingStep(user, 'Virtual memory');
    const recallGroup = within(dialog).getByRole('group', { name: /rate your recall/i });
    await user.click(within(recallGroup).getByRole('button', { name: /^again/i }));
    fireEvent.change(within(dialog).getByLabelText(/minutes actually spent/i), {
      target: { value: '9' },
    });
    await user.click(within(dialog).getByRole('button', { name: /log recall/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/repair revisit added for/i);

    const saved = stored();
    expect(saved.checkIns).toHaveLength(1);
    const checkIn = saved.checkIns[0];
    expect(checkIn).toMatchObject({ recall: 'again', minutes: 9, date: today });

    const repair = saved.sessions.find((session) => session.id === `ses_repair_${checkIn.id}`);
    expect(repair).toBeDefined();
    expect(repair).toMatchObject({
      topicId: topic.id,
      kind: 'revisit',
      repairFor: checkIn.id,
      pass: 0,
      completed: false,
    });
    // Repair is due the day after "Again" and never lands after the exam.
    expect(repair!.date >= addDays(today, 1)).toBe(true);
    expect(repair!.date <= examDate).toBe(true);
    // Confidence 2 minus 2 clamps to the floor of 1.
    expect(saved.topics.find((item) => item.id === topic.id)?.confidence).toBe(1);
  });

  it('abandons a check-in with "Not now" without logging it', async () => {
    const today = todayId();
    const topic = makeTopic(today, { name: 'Caching basics' });
    seed(makeSeededState(today, { topics: [topic] }));
    const user = userEvent.setup();
    render(<App />);

    const hero = await screen.findByRole('region', { name: 'Caching basics' });
    await user.click(within(hero).getByRole('button', { name: /start recall/i }));
    const dialog = screen.getByRole('dialog', { name: 'Caching basics' });
    await user.click(within(dialog).getByRole('button', { name: /not now/i }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const saved = stored();
    expect(saved.checkIns).toEqual([]);
    expect(saved.sessions.filter((session) => session.completed)).toEqual([]);
    expect(saved.topics.find((item) => item.id === topic.id)?.confidence).toBe(3);
  });

  /* ---------------------------------------------------------------- */
  /* Topics CRUD                                                       */
  /* ---------------------------------------------------------------- */

  it('adds a topic with inline validation, then edits, archives and restores it from Topics', async () => {
    const today = todayId();
    const existing = makeTopic(today, { id: 'topic_existing', name: 'Existing topic', subject: 'Computer Networks' });
    seed(makeSeededState(today, { topics: [existing] }));
    const user = userEvent.setup();
    render(<App />);

    await user.click(primaryNav().getByRole('button', { name: /^topics$/i }));
    expect(
      screen.getByRole('heading', { level: 1, name: /your topics/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Existing topic' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^add topic$/i }));
    const dialog = screen.getByRole('dialog', { name: /what are you studying/i });

    // Saving an untouched form surfaces every required-field error inline.
    await user.click(within(dialog).getByRole('button', { name: /^add topic$/i }));
    expect(within(dialog).getByText('Give this topic a name.')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Add a subject, like DSA or Operating Systems.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Choose the exam date.')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('alert')).toHaveLength(3);
    expect(screen.getByRole('dialog', { name: /what are you studying/i })).toBeInTheDocument();
    expect(stored().topics).toHaveLength(1);

    // Fill name + subject, then try a past exam date.
    const nameInput = within(dialog).getByLabelText(/topic name/i);
    const subjectInput = within(dialog).getByLabelText(/^subject$/i);
    await user.type(nameInput, 'B+ tree indexing');
    await user.type(subjectInput, 'DBMS');
    const dateInput = within(dialog).getByLabelText(/exam date/i);
    fireEvent.change(dateInput, { target: { value: addDays(today, -2) } });
    await user.click(within(dialog).getByRole('button', { name: /^add topic$/i }));

    expect(within(dialog).getByText("Exam date can't be in the past.")).toBeInTheDocument();
    expect(within(dialog).queryByText('Give this topic a name.')).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole('alert')).toHaveLength(1);

    // Fix the date and pick stronger difficulty/confidence ratings.
    const examDate = addDays(today, 20);
    fireEvent.change(dateInput, { target: { value: examDate } });
    await user.click(within(dialog).getByRole('radio', { name: /tough/i }));
    await user.click(within(dialog).getByRole('radio', { name: /confident/i }));
    await user.click(within(dialog).getByRole('button', { name: /^add topic$/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText(/"B\+ tree indexing" added/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'B+ tree indexing' }),
    ).toBeInTheDocument();

    let saved = stored();
    expect(saved.topics).toHaveLength(2);
    const added = saved.topics.find((topic) => topic.name === 'B+ tree indexing');
    expect(added).toBeDefined();
    expect(added).toMatchObject({
      name: 'B+ tree indexing',
      subject: 'DBMS',
      examDate,
      difficulty: 4,
      confidence: 4,
    });
    expect(added?.archived).toBeFalsy();
    const addedSessions = saved.sessions.filter((session) => session.topicId === added?.id);
    expect(addedSessions.length).toBeGreaterThan(0);

    // Edit: the dialog opens prefilled and saves under the same topic id.
    await user.click(screen.getByRole('button', { name: 'Edit B+ tree indexing' }));
    const editDialog = screen.getByRole('dialog', { name: /tune this topic/i });
    const editName = within(editDialog).getByLabelText(/topic name/i);
    expect(editName).toHaveValue('B+ tree indexing');
    await user.clear(editName);
    await user.type(editName, 'B+ tree storage');
    await user.click(within(editDialog).getByRole('button', { name: /save changes/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText(/"B\+ tree storage" updated/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'B+ tree storage' }),
    ).toBeInTheDocument();
    saved = stored();
    expect(saved.topics).toHaveLength(2);
    expect(saved.topics.find((topic) => topic.id === added?.id)).toMatchObject({
      id: added?.id,
      name: 'B+ tree storage',
      subject: 'DBMS',
      examDate,
      difficulty: 4,
      confidence: 4,
    });

    // Archive: the card leaves the active list and waits under the archive toggle.
    await user.click(screen.getByRole('button', { name: 'Archive B+ tree storage' }));
    expect(screen.getByText(/"B\+ tree storage" archived/i)).toBeInTheDocument();
    expect(stored().topics.find((topic) => topic.id === added?.id)?.archived).toBe(true);
    expect(
      screen.queryByRole('heading', { level: 3, name: 'B+ tree storage' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Existing topic' }),
    ).toBeInTheDocument();

    // Filtering to the now-empty DBMS subject explains why nothing is listed.
    const subjectFilters = screen.getByRole('group', { name: /filter topics by subject/i });
    await user.click(within(subjectFilters).getByRole('button', { name: /^DBMS/i }));
    expect(screen.getByText(/no active topics in this subject/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 3, name: 'Existing topic' }),
    ).not.toBeInTheDocument();

    const archivedToggle = screen.getByRole('button', { name: /archived topics/i });
    expect(archivedToggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(archivedToggle);
    expect(archivedToggle).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByRole('heading', { level: 3, name: 'B+ tree storage' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Archive B+ tree storage' }),
    ).not.toBeInTheDocument();

    // Restore: the topic comes back to the active list under the DBMS filter.
    await user.click(screen.getByRole('button', { name: 'Restore B+ tree storage' }));
    expect(screen.getByText(/"B\+ tree storage" restored/i)).toBeInTheDocument();
    expect(stored().topics.find((topic) => topic.id === added?.id)?.archived).toBe(false);
    expect(
      screen.getByRole('button', { name: 'Edit B+ tree storage' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/no active topics in this subject/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /archived topics/i }),
    ).not.toBeInTheDocument();
  });

  it('deletes a topic only after confirmation and removes its sessions and check-ins', async () => {
    const today = todayId();
    const keep = makeTopic(today, { id: 'topic_keep', name: 'Kept topic', subject: 'DBMS' });
    const remove = makeTopic(today, {
      id: 'topic_remove',
      name: 'Graph traversal',
      subject: 'DSA',
      confidence: 2,
    });
    const checkIns: AppState['checkIns'] = [
      { id: 'chk_previous', topicId: remove.id, date: addDays(today, -1), recall: 'shaky', minutes: 10 },
    ];
    const seeded = makeSeededState(today, { topics: [keep, remove], checkIns });
    // Precondition: both topics have planned sessions and a repair exists.
    expect(seeded.sessions.some((session) => session.topicId === keep.id)).toBe(true);
    expect(
      seeded.sessions.some((session) => session.id === 'ses_repair_chk_previous'),
    ).toBe(true);
    seed(seeded);
    const user = userEvent.setup();
    render(<App />);

    await user.click(primaryNav().getByRole('button', { name: /^topics$/i }));
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);

    // Declining the confirmation leaves the topic, its sessions and check-ins alone.
    await user.click(screen.getByRole('button', { name: 'Delete Graph traversal' }));
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Delete "Graph traversal"?'));
    expect(screen.getByRole('heading', { level: 3, name: 'Graph traversal' })).toBeInTheDocument();
    let saved = stored();
    expect(saved.topics).toHaveLength(2);
    expect(saved.checkIns).toHaveLength(1);
    expect(saved.sessions.some((session) => session.topicId === remove.id)).toBe(true);

    // Accepting removes the topic and cascades to all of its related records.
    confirmSpy.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Delete Graph traversal' }));
    expect(screen.getByText(/"Graph traversal" deleted from your plan/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { level: 3, name: 'Graph traversal' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Kept topic' })).toBeInTheDocument();

    saved = stored();
    expect(saved.topics.map((topic) => topic.id)).toEqual([keep.id]);
    expect(saved.checkIns).toEqual([]);
    expect(saved.sessions.some((session) => session.topicId === remove.id)).toBe(false);
    expect(saved.sessions.some((session) => session.topicId === keep.id)).toBe(true);
  });

  /* ---------------------------------------------------------------- */
  /* Settings, preferences and data                                    */
  /* ---------------------------------------------------------------- */

  it('saves name and daily minutes, flags zero study days, and resets to Welcome after confirmation', async () => {
    const today = todayId();
    seed(makeSeededState(today, { topics: [makeTopic(today, { name: 'Memory layout' })] }));
    const user = userEvent.setup();
    render(<App />);

    const dialog = await openSettings(user);
    expect(dialog).toHaveAttribute('aria-modal', 'true');

    const nameInput = within(dialog).getByLabelText(/your name/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Asha');

    const minutes = within(dialog).getByRole('slider', { name: /daily study time/i });
    fireEvent.change(minutes, { target: { value: '150' } });
    expect(within(dialog).getByText('150 min / day')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /save\s*&\s*replan/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent(/settings saved — plan updated/i);
    // The greeting picks up the new name from saved settings.
    expect(screen.getByText(/asha/i)).toBeInTheDocument();

    let saved = stored();
    expect(saved.settings.name).toBe('Asha');
    expect(saved.settings.dailyMinutes).toBe(150);
    expect(saved.sessions.length).toBeGreaterThan(0);

    // Saving again reflects the persisted values.
    const reopened = await openSettings(user);
    expect(within(reopened).getByLabelText(/your name/i)).toHaveValue('Asha');
    expect(within(reopened).getByText('150 min / day')).toBeInTheDocument();

    // Turn every study day off: validation appears and Save is disabled.
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    for (const day of days) {
      await user.click(within(reopened).getByRole('button', { name: day }));
    }
    expect(within(reopened).getByRole('alert')).toHaveTextContent(
      /pick at least one study day/i,
    );
    expect(
      within(reopened).getByRole('button', { name: /save\s*&\s*replan/i }),
    ).toBeDisabled();

    // Re-enable a single day: the error clears and saving is possible again.
    await user.click(within(reopened).getByRole('button', { name: 'Monday' }));
    expect(within(reopened).queryByRole('alert')).not.toBeInTheDocument();
    expect(
      within(reopened).getByRole('button', { name: /save\s*&\s*replan/i }),
    ).toBeEnabled();

    // Escape closes the modal without saving the day changes.
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    saved = stored();
    expect(saved.settings.studyDays).toHaveLength(7);
    expect(saved.settings.name).toBe('Asha');

    // Reset: confirmation is required, then storage is cleared and Welcome returns.
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const resetDialog = await openSettings(user);
    await user.click(
      within(resetDialog).getByRole('button', { name: /reset everything/i }),
    );

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Reset everything?'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: /study it once/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Primary' })).not.toBeInTheDocument();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(window.localStorage.getItem(UI_KEY)).toBeNull();
  });

  it('keeps the current plan when Reset or Load sample plan is declined, and swaps in the sample when confirmed', async () => {
    const today = todayId();
    const topic = makeTopic(today, { id: 'topic_mine', name: 'My own topic' });
    seed(makeSeededState(today, { topics: [topic] }));
    const user = userEvent.setup();
    render(<App />);

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const dialog = await openSettings(user);

    // Decline Reset: the dialog stays open and nothing is cleared or replaced.
    await user.click(within(dialog).getByRole('button', { name: /reset everything/i }));
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('Reset everything?'));
    expect(screen.getByRole('dialog', { name: /your study rhythm/i })).toBeInTheDocument();
    expect(stored().topics.map((item) => item.id)).toEqual([topic.id]);
    expect(window.localStorage.getItem(STORAGE_KEY)).not.toBeNull();

    // Decline Load sample: still the user's own single-topic plan.
    await user.click(within(dialog).getByRole('button', { name: /load sample plan/i }));
    expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('sample plan'));
    expect(screen.getByRole('dialog', { name: /your study rhythm/i })).toBeInTheDocument();
    expect(stored().topics.map((item) => item.id)).toEqual([topic.id]);

    // Accept Load sample: the dialog closes, the sample plan replaces the data, Today opens.
    confirmSpy.mockReturnValue(true);
    await user.click(within(dialog).getByRole('button', { name: /load sample plan/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent(/sample plan loaded/i);
    expect(
      await screen.findByRole('heading', { level: 1, name: /make it\s*stick/i }),
    ).toBeInTheDocument();

    const saved = stored();
    expect(saved.topics.length).toBeGreaterThanOrEqual(3);
    expect(saved.topics.some((item) => item.id === topic.id)).toBe(false);
    expect(saved.sessions.length).toBeGreaterThan(0);

    // The sample plan's topics show up in Topics.
    await user.click(primaryNav().getByRole('button', { name: /^topics$/i }));
    expect(
      screen.getByRole('heading', { level: 1, name: /your topics/i }),
    ).toBeInTheDocument();
    for (const sampleTopic of saved.topics) {
      expect(
        screen.getByRole('heading', { level: 3, name: sampleTopic.name }),
      ).toBeInTheDocument();
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('downloads a calendar file from Plan and a backup JSON from Settings', async () => {
    const today = todayId();
    const topic = makeTopic(today, { name: 'Normalization' });
    seed(makeSeededState(today, { topics: [topic] }));

    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-url');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});
    const user = userEvent.setup();
    render(<App />);

    await user.click(primaryNav().getByRole('button', { name: /^plan$/i }));
    expect(
      screen.getByRole('heading', { level: 1, name: /your next\s*two weeks/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /export \.ics/i }));

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    const icsAnchor = clickSpy.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(icsAnchor.getAttribute('download')).toBe('revisit-plan.ics');
    expect(icsAnchor.getAttribute('href')).toBe('blob:mock-url');
    const icsBlob = createSpy.mock.calls[0][0] as Blob;
    expect(icsBlob.type).toContain('text/calendar');
    expect(icsBlob.size).toBeGreaterThan(0);
    expect(screen.getByText(/calendar exported as revisit-plan\.ics/i)).toBeInTheDocument();

    const settings = await openSettings(user);
    await user.click(within(settings).getByRole('button', { name: /export backup/i }));

    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(clickSpy).toHaveBeenCalledTimes(2);
    const backupAnchor = clickSpy.mock.instances[1] as unknown as HTMLAnchorElement;
    expect(backupAnchor.getAttribute('download')).toBe(`revisit-backup-${today}.json`);
    const backupBlob = createSpy.mock.calls[1][0] as Blob;
    expect(backupBlob.type).toBe('application/json');
    expect(backupBlob.size).toBeGreaterThan(0);
    expect(
      within(settings).getByText(/backup exported\. keep it somewhere safe/i),
    ).toBeInTheDocument();

    await waitFor(() => expect(revokeSpy).toHaveBeenCalledTimes(2));
  });

  it('shows an inline error for an invalid import and replaces the plan for a confirmed valid backup', async () => {
    const today = todayId();
    const original = makeTopic(today, { name: 'Original topic', subject: 'DBMS' });
    seed(makeSeededState(today, { topics: [original] }));
    const user = userEvent.setup();
    render(<App />);

    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const dialog = await openSettings(user);
    const input = within(dialog).getByLabelText(/import backup file/i) as HTMLInputElement;

    // Invalid JSON shape: alert explains the problem and nothing is replaced.
    const badFile = new File(['{ "not": "a revisit backup" }'], 'broken.json', {
      type: 'application/json',
    });
    await user.upload(input, badFile);
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(/doesn.t look like a revisit backup/i);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(stored().topics.map((topic) => topic.name)).toEqual(['Original topic']);

    const imported = makeSeededState(today, {
      name: 'Mira',
      dailyMinutes: 120,
      topics: [
        makeTopic(today, {
          id: 'topic_imported',
          name: 'Imported topic',
          subject: 'DBMS',
          examDate: addDays(today, 18),
        }),
      ],
    });
    const goodFile = new File([JSON.stringify(imported)], 'revisit-backup.json', {
      type: 'application/json',
    });

    // Valid backup, but the replace confirmation is declined: nothing changes.
    await user.upload(input, goodFile);
    await waitFor(() =>
      expect(confirmSpy).toHaveBeenCalledWith('Replace your current plan with this backup?'),
    );
    expect(screen.getByRole('dialog', { name: /your study rhythm/i })).toBeInTheDocument();
    expect(stored().topics.map((topic) => topic.name)).toEqual(['Original topic']);
    expect(stored().settings.name).toBe('Revant');

    // Confirm the valid backup: it swaps in the imported topics and settings.
    confirmSpy.mockClear();
    confirmSpy.mockReturnValue(true);
    await user.upload(input, goodFile);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(confirmSpy).toHaveBeenCalledWith('Replace your current plan with this backup?');
    expect(screen.getByRole('status')).toHaveTextContent(/backup imported — your plan is restored/i);

    const saved = stored();
    expect(saved.topics.map((topic) => topic.name)).toEqual(['Imported topic']);
    expect(saved.settings.name).toBe('Mira');
    expect(saved.settings.dailyMinutes).toBe(120);
    // The imported plan is now live in Today.
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Imported topic' }),
    ).toBeInTheDocument();
  });

  /* ---------------------------------------------------------------- */
  /* Library + navigation                                              */
  /* ---------------------------------------------------------------- */

  it('lists a completed session in the Library with topic, recall badge and minutes, and filters it', async () => {
    const today = todayId();
    const topic = makeTopic(today, { name: 'Indexing', subject: 'DBMS' });
    const history: Session = {
      id: 'ses_history_done',
      topicId: topic.id,
      date: today,
      startMinute: 540,
      duration: 25,
      kind: 'learn',
      pass: 1,
      completed: true,
      completedAt: new Date().toISOString(),
      recall: 'nailed',
      actualMinutes: 22,
    };
    seed(makeSeededState(today, { topics: [topic], sessions: [history] }));
    const user = userEvent.setup();
    render(<App />);

    await user.click(primaryNav().getByRole('button', { name: /^library$/i }));
    expect(
      screen.getByRole('heading', { level: 1, name: /your recall\s*library/i }),
    ).toBeInTheDocument();

    const summary = screen.getByRole('region', { name: 'Recall summary' });
    expect(summary).toHaveTextContent(/1\s*session logged/i);
    expect(summary).toHaveTextContent(/22m\s*focus time/i);

    const list = screen.getByRole('list');
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Indexing');
    expect(rows[0]).toHaveTextContent('DBMS');
    expect(rows[0]).toHaveTextContent('Nailed it');
    expect(rows[0]).toHaveTextContent(/22 min spent/i);

    // Filtering by recall to a value with no matches shows the empty filter note.
    const recallFilters = screen.getByRole('group', { name: /filter by recall/i });
    await user.click(within(recallFilters).getByRole('button', { name: /^shaky/i }));
    expect(
      screen.getByText(/no logged sessions match these filters/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(
      within(screen.getByRole('list')).getAllByRole('listitem'),
    ).toHaveLength(1);
    // "Clear filters" resets both the subject and recall filters to All.
    expect(
      within(recallFilters).getByRole('button', { name: /^all/i }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(recallFilters).getByRole('button', { name: /^nailed it/i }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('navigates between Today, Plan, Topics and Library from the sidebar and marks the active item', async () => {
    const today = todayId();
    const topic = makeTopic(today, { name: 'Scheduling' });
    seed(makeSeededState(today, { topics: [topic] }));
    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole('heading', { level: 1, name: /make it\s*stick/i });
    expect(primaryNav().getByRole('button', { name: /^today$/i })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(primaryNav().getByRole('button', { name: /^plan$/i })).not.toHaveAttribute(
      'aria-current',
    );

    await user.click(primaryNav().getByRole('button', { name: /^plan$/i }));
    expect(
      screen.getByRole('heading', { level: 1, name: /your next\s*two weeks/i }),
    ).toBeInTheDocument();
    expect(primaryNav().getByRole('button', { name: /^plan$/i })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(primaryNav().getByRole('button', { name: /^topics$/i }));
    expect(
      screen.getByRole('heading', { level: 1, name: /your topics/i }),
    ).toBeInTheDocument();
    expect(primaryNav().getByRole('button', { name: /^topics$/i })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(primaryNav().getByRole('button', { name: /^library$/i }));
    expect(
      screen.getByRole('heading', { level: 1, name: /your recall\s*library/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        level: 2,
        name: /your library is waiting for its first check-in/i,
      }),
    ).toBeInTheDocument();
    expect(primaryNav().getByRole('button', { name: /^library$/i })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // The sidebar brand button returns to Today from any view.
    const sidebar = screen.getByLabelText('Revisit sidebar');
    await user.click(
      within(sidebar).getByRole('button', { name: /revisit — go to today/i }),
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: /make it\s*stick/i }),
    ).toBeInTheDocument();
    expect(primaryNav().getByRole('button', { name: /^today$/i })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('rolls a plan saved yesterday forward to today on mount and keeps the missed sitting intact', async () => {
    const today = todayId();
    const yesterday = addDays(today, -1);
    const topic = makeTopic(today, { name: 'Roll-forward topic' });
    // A plan generated as of yesterday: its first learn sitting is dated yesterday.
    const stale = makeSeededState(yesterday, { topics: [topic] });
    const missed = stale.sessions.find((session) => session.date === yesterday && !session.completed);
    expect(missed).toBeDefined();
    seed(stale);

    render(<App />);

    await waitFor(() => {
      const sessions = stored().sessions;
      // The missed sitting is preserved as history...
      expect(sessions.some((s) => s.id === missed!.id && s.date === yesterday)).toBe(true);
      // ...and fresh sitting(s) are planned from today with distinct ids.
      const fresh = sessions.filter((s) => s.date === today && !s.completed);
      expect(fresh.length).toBeGreaterThan(0);
      expect(sessions.filter((s) => s.date < today).map((s) => s.id)).toEqual([missed!.id]);
      expect(sessions.some((s) => s.date < today && s.id !== missed!.id)).toBe(false);
    });

    // Today's view surfaces at least one sitting that can be started.
    expect((await screen.findAllByRole('button', { name: /start recall/i })).length).toBeGreaterThan(0);
  });
});
