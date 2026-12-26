import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AppState, Energy, Settings, Topic, View } from './types';
import { addDays, formatShortDate, todayId } from './lib/dates';
import {
  generateSchedule,
  getNextExam,
  updateConfidenceAfterRecall,
} from './lib/engine';
import { buildIcs } from './lib/ics';
import { clearState, loadState, saveState } from './lib/storage';
import { createEmptyState, createSampleState } from './lib/sampleData';
import { Shell } from './components/Shell';
import { Welcome } from './components/Welcome';
import { TodayView } from './components/TodayView';
import { PlanView } from './components/PlanView';
import { TopicsView } from './components/TopicsView';
import { LibraryView } from './components/LibraryView';
import { TopicModal } from './components/TopicModal';
import { CheckInModal, type CheckInResult } from './components/CheckInModal';
import { SettingsModal, type SettingsSavePayload } from './components/SettingsModal';
import { Toast, buildSubjectColors, downloadFile } from './components/ui';

const UI_KEY = 'revisit:ui';

interface UiPrefs {
  energy: Energy;
  view: View;
}

const DEFAULT_PREFS: UiPrefs = { energy: 'medium', view: 'today' };
const VALID_VIEWS: readonly View[] = ['today', 'plan', 'topics', 'library'];
const VALID_ENERGIES: readonly Energy[] = ['light', 'medium', 'deep'];

function loadUiPrefs(): UiPrefs {
  try {
    const raw = window.localStorage.getItem(UI_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return DEFAULT_PREFS;
    const record = parsed as Record<string, unknown>;
    const energy = VALID_ENERGIES.includes(record.energy as Energy)
      ? (record.energy as Energy)
      : DEFAULT_PREFS.energy;
    const view = VALID_VIEWS.includes(record.view as View)
      ? (record.view as View)
      : DEFAULT_PREFS.view;
    return { energy, view };
  } catch {
    return DEFAULT_PREFS;
  }
}

function saveUiPrefs(prefs: UiPrefs): void {
  try {
    window.localStorage.setItem(UI_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be unavailable (private mode, quota); UI prefs are optional.
  }
}

/**
 * Rebuild the schedule around current topics, history, check-ins and energy.
 * generateSchedule keeps completed and past sessions intact.
 */
function replan(state: AppState, energy: Energy, today: string = todayId()): AppState {
  return {
    ...state,
    sessions: generateSchedule({
      topics: state.topics,
      sessions: state.sessions,
      checkIns: state.checkIns,
      today,
      energy,
      settings: state.settings,
    }),
  };
}

type TopicModalState = { mode: 'add' } | { mode: 'edit'; topic: Topic };

function randomSuffix(): string {
  return Math.random().toString(36).slice(2, 7);
}

export default function App() {
  const [state, setState] = useState<AppState | null>(() => loadState());
  const [prefs, setPrefs] = useState<UiPrefs>(() => loadUiPrefs());
  const [now, setNow] = useState<Date>(() => new Date());
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const [topicModal, setTopicModal] = useState<TopicModalState | null>(null);
  const [checkInSessionId, setCheckInSessionId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const { energy, view } = prefs;
  const today = todayId(now);

  /* Keep the greeting, date and "past its slot" tag honest while the tab stays open. */
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  /*
   * Roll the plan forward whenever the calendar day changes, including on
   * mount when the app reopens on a new day. Only replace state when the
   * generated sessions actually changed so a same-day reload stays quiet.
   */
  useEffect(() => {
    setState((previous) => {
      if (!previous) return previous;
      const next = replan(previous, energy, today);
      return JSON.stringify(next.sessions) === JSON.stringify(previous.sessions)
        ? previous
        : next;
    });
  }, [today, energy]);

  /* Persist the plan on every change. */
  useEffect(() => {
    if (state) saveState(state);
  }, [state]);

  /* Persist energy + active view while a plan exists. */
  useEffect(() => {
    if (state) saveUiPrefs(prefs);
  }, [prefs, state]);

  /* Return to the top of the page when switching views. */
  useEffect(() => {
    window.scrollTo?.(0, 0);
  }, [view]);

  const showToast = useCallback((message: string) => {
    setToast({ id: Date.now(), message });
  }, []);

  const nextExam = useMemo(() => {
    if (!state) return null;
    return getNextExam(
      state.topics.filter((topic) => !topic.archived),
      today,
    );
  }, [state, today]);

  const subjectColors = useMemo(
    () => buildSubjectColors(state ? state.topics : []),
    [state],
  );

  const handleNavigate = useCallback((nextView: View) => {
    setPrefs((previous) => ({ ...previous, view: nextView }));
  }, []);

  /* ---------------- Welcome actions ---------------- */

  const activatePlan = useCallback(
    (base: AppState, message: string) => {
      const next = replan(base, energy, today);
      setState(next);
      saveState(next);
      setPrefs((previous) => ({ ...previous, view: 'today' }));
      showToast(message);
    },
    [energy, today, showToast],
  );

  const handleStartFresh = useCallback(() => {
    activatePlan(createEmptyState(today), 'Fresh notebook ready — add your first topic.');
  }, [activatePlan, today]);

  const handleTrySample = useCallback(() => {
    activatePlan(
      createSampleState(today, energy),
      'Sample plan loaded — look around, then make it yours.',
    );
  }, [activatePlan, energy, today]);

  /* ---------------- Energy ---------------- */

  const handleEnergyChange = useCallback(
    (nextEnergy: Energy) => {
      setPrefs((previous) => ({ ...previous, energy: nextEnergy }));
      setState((previous) => (previous ? replan(previous, nextEnergy, today) : previous));
    },
    [today],
  );

  /* ---------------- Topics ---------------- */

  const handleSaveTopic = useCallback(
    (topic: Topic) => {
      if (!state) return;
      const exists = state.topics.some((item) => item.id === topic.id);
      const topics = exists
        ? state.topics.map((item) => (item.id === topic.id ? topic : item))
        : [...state.topics, topic];
      const next = replan({ ...state, topics }, energy, today);
      setState(next);
      setTopicModal(null);
      showToast(
        exists
          ? `"${topic.name}" updated — plan refreshed.`
          : `"${topic.name}" added — sittings scheduled.`,
      );
    },
    [state, energy, today, showToast],
  );

  const handleArchiveTopic = useCallback(
    (topicId: string) => {
      if (!state) return;
      const target = state.topics.find((topic) => topic.id === topicId);
      if (!target) return;
      const topics = state.topics.map((topic) =>
        topic.id === topicId ? { ...topic, archived: true } : topic,
      );
      const next = replan({ ...state, topics }, energy, today);
      setState(next);
      showToast(`"${target.name}" archived — its slots were freed up.`);
    },
    [state, energy, today, showToast],
  );

  const handleRestoreTopic = useCallback(
    (topicId: string) => {
      if (!state) return;
      const target = state.topics.find((topic) => topic.id === topicId);
      if (!target) return;
      const topics = state.topics.map((topic) =>
        topic.id === topicId ? { ...topic, archived: false } : topic,
      );
      const next = replan({ ...state, topics }, energy, today);
      setState(next);
      showToast(`"${target.name}" restored — it's back in your plan.`);
    },
    [state, energy, today, showToast],
  );

  const handleDeleteTopic = useCallback(
    (topicId: string) => {
      if (!state) return;
      const target = state.topics.find((topic) => topic.id === topicId);
      if (!target) return;
      const base: AppState = {
        ...state,
        topics: state.topics.filter((topic) => topic.id !== topicId),
        sessions: state.sessions.filter((session) => session.topicId !== topicId),
        checkIns: state.checkIns.filter((checkIn) => checkIn.topicId !== topicId),
      };
      const next = replan(base, energy, today);
      setState(next);
      showToast(`"${target.name}" deleted from your plan.`);
    },
    [state, energy, today, showToast],
  );

  /* ---------------- Recall check-in ---------------- */

  const checkInSession = state?.sessions.find((session) => session.id === checkInSessionId) ?? null;
  const checkInTopic = checkInSession
    ? state?.topics.find((topic) => topic.id === checkInSession.topicId) ?? null
    : null;

  const handleCheckInSubmit = useCallback(
    (result: CheckInResult) => {
      if (!state) return;
      const session = state.sessions.find((item) => item.id === result.sessionId);
      if (!session) return;
      const topic = state.topics.find((item) => item.id === session.topicId);
      if (!topic) return;

      const { recall, minutes } = result;
      const nowIso = new Date().toISOString();

      const topics = state.topics.map((item) =>
        item.id === topic.id ? updateConfidenceAfterRecall(item, recall) : item,
      );

      const checkIns =
        recall === 'nailed'
          ? state.checkIns
          : [
              ...state.checkIns,
              {
                id: `chk_${Date.now()}_${randomSuffix()}`,
                topicId: topic.id,
                date: today,
                recall,
                minutes,
              },
            ];

      const sessions = state.sessions.map((item) =>
        item.id === session.id
          ? {
              ...item,
              completed: true,
              completedAt: nowIso,
              recall,
              actualMinutes: minutes,
            }
          : item,
      );

      const next = replan({ ...state, topics, checkIns, sessions }, energy, today);
      setState(next);
      setCheckInSessionId(null);

      if (recall === 'nailed') {
        showToast('Logged — no repair needed.');
        return;
      }

      const repairDate = addDays(today, recall === 'again' ? 1 : 2);
      const dateLabel = formatShortDate(repairDate, today);
      if (repairDate > topic.examDate) {
        showToast(`Logged. Repair revisit added for ${dateLabel} if before your exam.`);
      } else {
        showToast(`Logged. Repair revisit added for ${dateLabel}.`);
      }
    },
    [state, energy, today, showToast],
  );

  /* ---------------- Settings & data ---------------- */

  const handleSettingsSave = useCallback(
    ({ settings: draft, name, examLabel }: SettingsSavePayload) => {
      if (!state) return;
      const settings: Settings = { ...draft, name, examLabel };
      const base: AppState = { ...state, settings };
      const next = replan(base, energy, today);
      setState(next);
      setSettingsOpen(false);
      showToast('Settings saved — plan updated.');
    },
    [state, energy, today, showToast],
  );

  const handleImport = useCallback(
    (imported: AppState) => {
      setState(imported);
      saveState(imported);
      setSettingsOpen(false);
      showToast('Backup imported — your plan is restored.');
    },
    [showToast],
  );

  const handleLoadSample = useCallback(() => {
    const base = createSampleState(today, energy);
    const next = replan(base, energy, today);
    setState(next);
    saveState(next);
    setSettingsOpen(false);
    setPrefs((previous) => ({ ...previous, view: 'today' }));
    showToast('Sample plan loaded — look around, then make it yours.');
  }, [energy, today, showToast]);

  const handleReset = useCallback(() => {
    clearState();
    try {
      window.localStorage.removeItem(UI_KEY);
    } catch {
      // Ignore storage failures during reset.
    }
    setState(null);
    setSettingsOpen(false);
    setTopicModal(null);
    setCheckInSessionId(null);
    setPrefs(DEFAULT_PREFS);
  }, []);

  const handleExportIcs = useCallback(() => {
    if (!state) return;
    const ics = buildIcs(state.sessions, state.topics, state.settings, today);
    downloadFile('revisit-plan.ics', ics, 'text/calendar;charset=utf-8');
    showToast('Calendar exported as revisit-plan.ics.');
  }, [state, today, showToast]);

  /* ---------------- Render ---------------- */

  if (!state) {
    return (
      <>
        <Welcome onTrySample={handleTrySample} onStartFresh={handleStartFresh} />
        {toast && (
          <Toast key={toast.id} message={toast.message} onDismiss={() => setToast(null)} />
        )}
      </>
    );
  }

  return (
    <>
      <Shell
        view={view}
        today={today}
        nextExam={nextExam}
        onNavigate={handleNavigate}
        onOpenSettings={() => setSettingsOpen(true)}
      >
        {view === 'today' && (
          <TodayView
            state={state}
            energy={energy}
            today={today}
            now={now}
            onEnergyChange={handleEnergyChange}
            onStartRecall={setCheckInSessionId}
            onAddTopic={() => setTopicModal({ mode: 'add' })}
            onTrySample={handleTrySample}
            onOpenSettings={() => setSettingsOpen(true)}
            onNavigate={handleNavigate}
          />
        )}
        {view === 'plan' && (
          <PlanView
            state={state}
            today={today}
            onExportIcs={handleExportIcs}
            onAddTopic={() => setTopicModal({ mode: 'add' })}
            onOpenSettings={() => setSettingsOpen(true)}
            onStartRecall={setCheckInSessionId}
            onNavigate={handleNavigate}
          />
        )}
        {view === 'topics' && (
          <TopicsView
            state={state}
            today={today}
            onAddTopic={() => setTopicModal({ mode: 'add' })}
            onEditTopic={(topic) => setTopicModal({ mode: 'edit', topic })}
            onArchiveTopic={handleArchiveTopic}
            onRestoreTopic={handleRestoreTopic}
            onDeleteTopic={handleDeleteTopic}
            onTrySample={handleTrySample}
          />
        )}
        {view === 'library' && <LibraryView state={state} today={today} />}
      </Shell>

      {topicModal && (
        <TopicModal
          mode={topicModal.mode}
          initialTopic={topicModal.mode === 'edit' ? topicModal.topic : null}
          today={today}
          onSave={handleSaveTopic}
          onClose={() => setTopicModal(null)}
        />
      )}

      {checkInSession && checkInTopic && (
        <CheckInModal
          key={checkInSession.id}
          session={checkInSession}
          topic={checkInTopic}
          subjectColors={subjectColors}
          onClose={() => setCheckInSessionId(null)}
          onSubmit={handleCheckInSubmit}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          state={state}
          energy={energy}
          today={today}
          onClose={() => setSettingsOpen(false)}
          onSave={handleSettingsSave}
          onImport={handleImport}
          onLoadSample={handleLoadSample}
          onReset={handleReset}
        />
      )}

      {toast && <Toast key={toast.id} message={toast.message} onDismiss={() => setToast(null)} />}
    </>
  );
}
