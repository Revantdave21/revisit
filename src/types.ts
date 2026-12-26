export type Energy = 'light' | 'medium' | 'deep';
export type Confidence = 1 | 2 | 3 | 4 | 5;
export type Difficulty = 1 | 2 | 3 | 4 | 5;
export type Recall = 'again' | 'shaky' | 'nailed';
export type View = 'today' | 'plan' | 'topics' | 'library';
export type SessionKind = 'learn' | 'revisit';

export interface Topic {
  id: string;
  name: string;
  subject: string;
  /** Local calendar day in YYYY-MM-DD format. */
  examDate: string;
  difficulty: Difficulty;
  confidence: Confidence;
  /** ISO timestamp. */
  createdAt: string;
  archived?: boolean;
}

export interface Session {
  id: string;
  topicId: string;
  /** Local calendar day in YYYY-MM-DD format. */
  date: string;
  /** Minutes from local midnight. */
  startMinute: number;
  duration: number;
  kind: SessionKind;
  /** 1 = first learn, 1..3 = revisit pass, 0 = repair session. */
  pass: number;
  completed: boolean;
  /** ISO timestamp. */
  completedAt?: string;
  recall?: Recall;
  actualMinutes?: number;
  /** Set on a repair session created from a check-in. */
  repairFor?: string;
  /** True once the learner opens the recall timer for this session. */
  started?: boolean;
}

export interface CheckIn {
  id: string;
  topicId: string;
  /** Local calendar day in YYYY-MM-DD format. */
  date: string;
  recall: 'again' | 'shaky';
  minutes: number;
}

export interface Settings {
  name: string;
  examLabel: string;
  /** Planned focused minutes per study day. */
  dailyMinutes: number;
  /** HH:MM in 24-hour local time. */
  startTime: string;
  /** JavaScript day numbers: 0 = Sunday … 6 = Saturday. */
  studyDays: number[];
}

export interface AppState {
  version: 1;
  topics: Topic[];
  sessions: Session[];
  checkIns: CheckIn[];
  settings: Settings;
}

export interface GenerateScheduleInput {
  topics: Topic[];
  sessions: Session[];
  checkIns: CheckIn[];
  today: string;
  horizonDays?: number;
  energy?: Energy;
  settings: Pick<Settings, 'dailyMinutes' | 'startTime' | 'studyDays'>;
}

export interface StudyStats {
  sessionsCompleted: number;
  totalMinutes: number;
  recallRate: number | null;
  nailed: number;
  shaky: number;
  again: number;
  activeDays: number;
}
