import type {
  AppState,
  CheckIn,
  Recall,
  Session,
  Settings,
  Topic,
} from '../types';

export type ParseAppStateResult =
  | { ok: true; state: AppState }
  | { ok: false; errors: string[] };

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SESSION_RECALLS: readonly Recall[] = ['again', 'shaky', 'nailed'];
const CHECKIN_RECALLS: readonly CheckIn['recall'][] = ['again', 'shaky'];
const SESSION_KINDS: readonly Session['kind'][] = ['learn', 'revisit'];
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** True for a real calendar day formatted exactly as YYYY-MM-DD. */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const limit = month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1];
  return day <= limit;
}

/** True for a 24-hour local time formatted exactly as HH:MM. */
export function isValidTimeString(value: unknown): value is string {
  return typeof value === 'string' && TIME_PATTERN.test(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function show(value: unknown): string {
  if (typeof value === 'string') return `"${value}"`;
  if (value === undefined) return 'undefined';
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

function readOptionalString(
  raw: Record<string, unknown>,
  key: string,
  path: string,
  errors: string[],
): string | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    errors.push(`${path}.${key}: expected text`);
    return undefined;
  }
  return value;
}

function readOptionalBoolean(
  raw: Record<string, unknown>,
  key: string,
  path: string,
  errors: string[],
): boolean | undefined {
  const value = raw[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    errors.push(`${path}.${key}: expected true or false`);
    return undefined;
  }
  return value;
}

function parseTopics(value: unknown, errors: string[]): Topic[] {
  if (!Array.isArray(value)) {
    errors.push('topics: expected a list of topics');
    return [];
  }
  const topics: Topic[] = [];
  const ids = new Set<string>();

  value.forEach((raw, index) => {
    const path = `topics[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${path}: expected a topic object`);
      return;
    }
    const startErrors = errors.length;

    const id = raw.id;
    if (typeof id !== 'string' || id.trim().length === 0) {
      errors.push(`${path}.id: expected a non-empty id`);
    } else if (ids.has(id)) {
      errors.push(`${path}.id: duplicate topic id "${id}"`);
    } else {
      ids.add(id);
    }

    const name = raw.name;
    if (typeof name !== 'string' || name.trim().length === 0) {
      errors.push(`${path}.name: expected a topic name`);
    }

    const subject = raw.subject;
    if (typeof subject !== 'string' || subject.trim().length === 0) {
      errors.push(`${path}.subject: expected a subject`);
    }

    const examDate = raw.examDate;
    if (!isValidDateString(examDate)) {
      errors.push(`${path}.examDate: ${show(examDate)} is not a valid date (expected YYYY-MM-DD)`);
    }

    const difficulty = raw.difficulty;
    if (!isIntegerInRange(difficulty, 1, 5)) {
      errors.push(`${path}.difficulty: expected a whole number from 1 to 5`);
    }

    const confidence = raw.confidence;
    if (!isIntegerInRange(confidence, 1, 5)) {
      errors.push(`${path}.confidence: expected a whole number from 1 to 5`);
    }

    const createdAt = raw.createdAt;
    if (typeof createdAt !== 'string' || createdAt.length === 0) {
      errors.push(`${path}.createdAt: expected a timestamp string`);
    }

    const archived = readOptionalBoolean(raw, 'archived', path, errors);

    if (errors.length > startErrors) return;

    const topic: Topic = {
      id: id as string,
      name: name as string,
      subject: subject as string,
      examDate: examDate as string,
      difficulty: difficulty as Topic['difficulty'],
      confidence: confidence as Topic['confidence'],
      createdAt: createdAt as string,
    };
    if (archived !== undefined) topic.archived = archived;
    topics.push(topic);
  });

  return topics;
}

function parseSessions(value: unknown, errors: string[]): Session[] {
  if (!Array.isArray(value)) {
    errors.push('sessions: expected a list of sessions');
    return [];
  }
  const sessions: Session[] = [];
  const ids = new Set<string>();

  value.forEach((raw, index) => {
    const path = `sessions[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${path}: expected a session object`);
      return;
    }
    const startErrors = errors.length;

    const id = raw.id;
    if (typeof id !== 'string' || id.trim().length === 0) {
      errors.push(`${path}.id: expected a non-empty id`);
    } else if (ids.has(id)) {
      errors.push(`${path}.id: duplicate session id "${id}"`);
    } else {
      ids.add(id);
    }

    const topicId = raw.topicId;
    if (typeof topicId !== 'string' || topicId.trim().length === 0) {
      errors.push(`${path}.topicId: expected a topic id`);
    }

    const date = raw.date;
    if (!isValidDateString(date)) {
      errors.push(`${path}.date: ${show(date)} is not a valid date (expected YYYY-MM-DD)`);
    }

    const startMinute = raw.startMinute;
    if (!isFiniteNumber(startMinute) || startMinute < 0 || startMinute > 1439) {
      errors.push(`${path}.startMinute: expected minutes from midnight between 0 and 1439`);
    }

    const duration = raw.duration;
    if (!isFiniteNumber(duration) || duration < 1 || duration > 240) {
      errors.push(`${path}.duration: expected minutes between 1 and 240`);
    }

    const kind = raw.kind;
    if (!SESSION_KINDS.includes(kind as Session['kind'])) {
      errors.push(`${path}.kind: expected "learn" or "revisit"`);
    }

    const pass = raw.pass;
    if (!isIntegerInRange(pass, 0, 4)) {
      errors.push(`${path}.pass: expected a whole number from 0 to 4`);
    }

    const completed = raw.completed;
    if (typeof completed !== 'boolean') {
      errors.push(`${path}.completed: expected true or false`);
    }

    const completedAt = readOptionalString(raw, 'completedAt', path, errors);

    const recall = raw.recall;
    if (recall !== undefined && !SESSION_RECALLS.includes(recall as Recall)) {
      errors.push(`${path}.recall: invalid recall ${show(recall)} (expected again, shaky or nailed)`);
    }

    const actualMinutes = raw.actualMinutes;
    if (
      actualMinutes !== undefined &&
      (!isFiniteNumber(actualMinutes) || actualMinutes <= 0)
    ) {
      errors.push(`${path}.actualMinutes: expected a positive number of minutes`);
    }

    const repairFor = readOptionalString(raw, 'repairFor', path, errors);
    const started = readOptionalBoolean(raw, 'started', path, errors);

    if (errors.length > startErrors) return;

    const session: Session = {
      id: id as string,
      topicId: topicId as string,
      date: date as string,
      startMinute: startMinute as number,
      duration: duration as number,
      kind: kind as Session['kind'],
      pass: pass as number,
      completed: completed as boolean,
    };
    if (completedAt !== undefined) session.completedAt = completedAt;
    if (recall !== undefined) session.recall = recall as Recall;
    if (actualMinutes !== undefined) session.actualMinutes = actualMinutes as number;
    if (repairFor !== undefined) session.repairFor = repairFor;
    if (started !== undefined) session.started = started;
    sessions.push(session);
  });

  return sessions;
}

function parseCheckIns(value: unknown, errors: string[]): CheckIn[] {
  if (!Array.isArray(value)) {
    errors.push('checkIns: expected a list of check-ins');
    return [];
  }
  const checkIns: CheckIn[] = [];
  const ids = new Set<string>();

  value.forEach((raw, index) => {
    const path = `checkIns[${index}]`;
    if (!isRecord(raw)) {
      errors.push(`${path}: expected a check-in object`);
      return;
    }
    const startErrors = errors.length;

    const id = raw.id;
    if (typeof id !== 'string' || id.trim().length === 0) {
      errors.push(`${path}.id: expected a non-empty id`);
    } else if (ids.has(id)) {
      errors.push(`${path}.id: duplicate check-in id "${id}"`);
    } else {
      ids.add(id);
    }

    const topicId = raw.topicId;
    if (typeof topicId !== 'string' || topicId.trim().length === 0) {
      errors.push(`${path}.topicId: expected a topic id`);
    }

    const date = raw.date;
    if (!isValidDateString(date)) {
      errors.push(`${path}.date: ${show(date)} is not a valid date (expected YYYY-MM-DD)`);
    }

    const recall = raw.recall;
    if (!CHECKIN_RECALLS.includes(recall as CheckIn['recall'])) {
      errors.push(`${path}.recall: invalid check-in recall ${show(recall)} (expected again or shaky)`);
    }

    const minutes = raw.minutes;
    if (!isFiniteNumber(minutes) || minutes < 0) {
      errors.push(`${path}.minutes: expected zero or more minutes`);
    }

    if (errors.length > startErrors) return;

    checkIns.push({
      id: id as string,
      topicId: topicId as string,
      date: date as string,
      recall: recall as CheckIn['recall'],
      minutes: minutes as number,
    });
  });

  return checkIns;
}

function parseSettings(value: unknown, errors: string[]): Settings {
  const fallback: Settings = {
    name: '',
    examLabel: '',
    dailyMinutes: 90,
    startTime: '09:00',
    studyDays: [1, 2, 3, 4, 5, 6],
  };
  if (!isRecord(value)) {
    errors.push('settings: expected a settings object');
    return fallback;
  }

  let name = fallback.name;
  if (typeof value.name !== 'string') {
    errors.push('settings.name: expected text');
  } else {
    name = value.name;
  }

  let examLabel = fallback.examLabel;
  if (typeof value.examLabel !== 'string') {
    errors.push('settings.examLabel: expected text');
  } else {
    examLabel = value.examLabel;
  }

  let dailyMinutes = fallback.dailyMinutes;
  if (!isIntegerInRange(value.dailyMinutes, 30, 240)) {
    errors.push('settings.dailyMinutes: expected a whole number from 30 to 240');
  } else {
    dailyMinutes = value.dailyMinutes;
  }

  let startTime = fallback.startTime;
  if (!isValidTimeString(value.startTime)) {
    errors.push(`settings.startTime: ${show(value.startTime)} is not a valid time (expected HH:MM)`);
  } else {
    startTime = value.startTime;
  }

  const studyDays: number[] = [];
  if (!Array.isArray(value.studyDays)) {
    errors.push('settings.studyDays: expected a list of weekdays');
  } else {
    if (value.studyDays.length === 0) {
      errors.push('settings.studyDays: pick at least one study day');
    }
    const seen = new Set<number>();
    value.studyDays.forEach((day, index) => {
      if (!isIntegerInRange(day, 0, 6)) {
        errors.push(`settings.studyDays[${index}]: expected a day from 0 (Sunday) to 6 (Saturday)`);
      } else if (seen.has(day)) {
        errors.push(`settings.studyDays: duplicate study day ${day}`);
      } else {
        seen.add(day);
        studyDays.push(day);
      }
    });
  }

  return {
    name,
    examLabel,
    dailyMinutes,
    startTime,
    studyDays: studyDays.length > 0 ? studyDays : fallback.studyDays,
  };
}

/**
 * Validate and sanitize an untrusted value into an AppState.
 * Unknown fields are dropped; every returned object is freshly built.
 */
export function parseAppState(value: unknown): ParseAppStateResult {
  if (!isRecord(value)) {
    return { ok: false, errors: ['Expected a Revisit backup object.'] };
  }

  const errors: string[] = [];

  if (value.version !== 1) {
    errors.push(`version: expected 1, received ${show(value.version)}`);
  }

  const topics = parseTopics(value.topics, errors);
  const sessions = parseSessions(value.sessions, errors);
  const checkIns = parseCheckIns(value.checkIns, errors);
  const settings = parseSettings(value.settings, errors);

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    state: {
      version: 1,
      topics,
      sessions,
      checkIns,
      settings,
    },
  };
}

/** Parse raw JSON text and validate it as an AppState. */
export function parseAppStateJson(raw: string): ParseAppStateResult {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, errors: ['The file is empty — choose a Revisit backup (.json).'] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      ok: false,
      errors: ['The file is not valid JSON — it may be incomplete or damaged.'],
    };
  }
  return parseAppState(parsed);
}

/** Alias with a validation-style name. */
export function validateAppState(value: unknown): ParseAppStateResult {
  return parseAppState(value);
}
