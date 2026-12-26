import type { AppState, Energy, Session, Settings, Topic } from '../types';
import { addDays } from './dates';
import { generateSchedule } from './engine';

interface SampleHistorySpec {
  id: string;
  topicId: string;
  date: string;
  startMinute: number;
  duration: number;
  kind: Session['kind'];
  pass: number;
  recall?: Session['recall'];
  actualMinutes: number;
}

function completedAtFor(date: string, startMinute: number, actualMinutes: number): string {
  const hours = Math.floor(startMinute / 60);
  const minutes = startMinute % 60;
  const start = new Date(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
    hours,
    minutes,
    0,
    0,
  );
  start.setMinutes(start.getMinutes() + Math.round(actualMinutes));
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  return (
    `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}` +
    `T${pad(start.getHours())}:${pad(start.getMinutes())}:${pad(start.getSeconds())}.000Z`
  );
}

function toCompletedSession(spec: SampleHistorySpec): Session {
  return {
    id: spec.id,
    topicId: spec.topicId,
    date: spec.date,
    startMinute: spec.startMinute,
    duration: spec.duration,
    kind: spec.kind,
    pass: spec.pass,
    completed: true,
    completedAt: completedAtFor(spec.date, spec.startMinute, spec.actualMinutes),
    ...(spec.recall !== undefined ? { recall: spec.recall } : {}),
    actualMinutes: spec.actualMinutes,
  };
}

/** A blank, valid starting state. */
export function createEmptyState(today: string, name = 'there'): AppState {
  void today;
  return {
    version: 1,
    topics: [],
    sessions: [],
    checkIns: [],
    settings: {
      name,
      examLabel: 'End-semester exams',
      dailyMinutes: 90,
      startTime: '09:00',
      studyDays: [1, 2, 3, 4, 5, 6],
    },
  };
}

/**
 * A believable third-year BTech sample: five topics across four subjects, a
 * little completed history, and a fresh schedule generated for `today`.
 * Pure and deterministic — every date is derived from `today`.
 */
export function createSampleState(today: string, energy: Energy = 'medium'): AppState {
  const createdAt = `${today}T08:00:00.000Z`;

  const topics: Topic[] = [
    {
      id: 'topic_os_deadlock',
      name: 'Deadlock & scheduling',
      subject: 'Operating Systems',
      examDate: addDays(today, 9),
      difficulty: 5,
      confidence: 2,
      createdAt,
    },
    {
      id: 'topic_dbms_norm',
      name: 'Normalization & transactions',
      subject: 'DBMS',
      examDate: addDays(today, 12),
      difficulty: 4,
      confidence: 2,
      createdAt,
    },
    {
      id: 'topic_dsa_graphs',
      name: 'Graphs: shortest paths',
      subject: 'DSA',
      examDate: addDays(today, 16),
      difficulty: 5,
      confidence: 1,
      createdAt,
    },
    {
      id: 'topic_cn_tcp',
      name: 'TCP congestion control',
      subject: 'Computer Networks',
      examDate: addDays(today, 21),
      difficulty: 3,
      confidence: 3,
      createdAt,
    },
    {
      id: 'topic_os_paging',
      name: 'Virtual memory & paging',
      subject: 'Operating Systems',
      examDate: addDays(today, 27),
      difficulty: 4,
      confidence: 3,
      createdAt,
    },
  ];

  // History is deliberately small and fully completed:
  // - Deadlock: learned 4 days ago with no recall yet, so its first revisit
  //   (gap of 3 days for difficulty 5 / confidence 2) is overdue and lands today.
  // - DBMS: learned yesterday, so its first revisit falls in a couple of days.
  // - TCP: an older, fully completed cycle (learn + three nailed revisits at
  //   gaps 1, 2 and 5) so progress and recall stats are visible.
  // - Graphs and Paging have no history: they are new learns today.
  const historySpecs: SampleHistorySpec[] = [
    {
      id: 'hist_os_deadlock_learn',
      topicId: 'topic_os_deadlock',
      date: addDays(today, -4),
      startMinute: 9 * 60,
      duration: 25,
      kind: 'learn',
      pass: 1,
      actualMinutes: 28,
    },
    {
      id: 'hist_dbms_norm_learn',
      topicId: 'topic_dbms_norm',
      date: addDays(today, -1),
      startMinute: 9 * 60 + 30,
      duration: 25,
      kind: 'learn',
      pass: 1,
      actualMinutes: 25,
    },
    {
      id: 'hist_cn_tcp_learn',
      topicId: 'topic_cn_tcp',
      date: addDays(today, -12),
      startMinute: 9 * 60,
      duration: 25,
      kind: 'learn',
      pass: 1,
      recall: 'nailed',
      actualMinutes: 26,
    },
    {
      id: 'hist_cn_tcp_revisit_2',
      topicId: 'topic_cn_tcp',
      date: addDays(today, -11),
      startMinute: 9 * 60,
      duration: 25,
      kind: 'revisit',
      pass: 2,
      recall: 'nailed',
      actualMinutes: 24,
    },
    {
      id: 'hist_cn_tcp_revisit_3',
      topicId: 'topic_cn_tcp',
      date: addDays(today, -10),
      startMinute: 9 * 60,
      duration: 25,
      kind: 'revisit',
      pass: 3,
      recall: 'nailed',
      actualMinutes: 25,
    },
    {
      id: 'hist_cn_tcp_revisit_4',
      topicId: 'topic_cn_tcp',
      date: addDays(today, -7),
      startMinute: 9 * 60,
      duration: 25,
      kind: 'revisit',
      pass: 4,
      recall: 'nailed',
      actualMinutes: 23,
    },
  ];

  const history: Session[] = historySpecs.map(toCompletedSession);
  const checkIns: AppState['checkIns'] = [];
  const settings: Settings = {
    name: 'Revant',
    examLabel: 'End-semester exams',
    dailyMinutes: 90,
    startTime: '09:00',
    studyDays: [1, 2, 3, 4, 5, 6],
  };

  const sessions = generateSchedule({
    topics,
    sessions: history,
    checkIns,
    today,
    energy,
    settings,
  });

  return {
    version: 1,
    topics,
    sessions,
    checkIns,
    settings,
  };
}
