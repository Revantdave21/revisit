import type {
  CheckIn,
  Confidence,
  Energy,
  GenerateScheduleInput,
  Recall,
  Session,
  StudyStats,
  Topic,
} from '../types';
import { addDays, dayOfWeek, timeStringToMinutes } from './dates';

/** Base session length per energy level, in minutes. */
export const SESSION_DURATIONS = { light: 15, medium: 25, deep: 35 } as const;

/** How much of the daily minute budget each energy level makes usable. */
export const ENERGY_FACTORS = { light: 0.7, medium: 1, deep: 1.3 } as const;

const MAX_BLOCKS_PER_DAY = 8;
const MIN_BLOCKS_PER_DAY = 1;
const REVISIT_PASS_COUNT = 3;
const SESSION_GAP_MINUTES = 5;
const MINUTES_PER_DAY = 1440;
/** Default planning horizon: today through today + 14 days, both inclusive. */
export const DEFAULT_HORIZON_DAYS = 14;
const REPAIR_DELAYS: Record<CheckIn['recall'], number> = { again: 1, shaky: 2 };

type SessionKind = Session['kind'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Length in minutes of one study block for the given energy level. */
export function getBlockDuration(energy: Energy = 'medium'): number {
  return SESSION_DURATIONS[energy];
}

/** Number of blocks that fit in the daily budget (clamped to 1..8). */
export function getBlockCount(dailyMinutes: number, energy: Energy = 'medium'): number {
  const duration = getBlockDuration(energy);
  const raw = Math.max(
    1,
    Math.round((dailyMinutes * ENERGY_FACTORS[energy]) / duration),
  );
  return clamp(raw, MIN_BLOCKS_PER_DAY, MAX_BLOCKS_PER_DAY);
}

/**
 * Spaced-revisit intervals (days after the first learn) for three revisit
 * passes: pass 2, pass 3 and pass 4. Lower confidence relative to difficulty
 * means a longer first gap.
 */
export function getRevisitGaps(difficulty: number, confidence: number): [number, number, number] {
  const base = clamp(Math.round(1 + (difficulty - confidence) * 0.6), 1, 4);
  return [base, Math.round(base * 2.2), Math.round(base * 4.5)];
}

interface Candidate {
  id: string;
  topic: Topic;
  kind: SessionKind;
  pass: number;
  /** First local date the candidate may be scheduled on (clamped to today). */
  earliest: string;
  /** Ideal spaced-repetition date for regular revisits. */
  target?: string;
  /** Check-in id for repair sessions. */
  repairFor?: string;
  isRepair: boolean;
  priorityScore: number;
}

function priorityScoreOf(topic: Topic): number {
  return topic.difficulty * (6 - topic.confidence);
}

/**
 * Deterministic session-id allocator. Preserved records keep their ids
 * untouched, so any planned session whose canonical base id is already taken
 * (e.g. a missed past session with the same canonical id) receives a stable
 * `_<YYYYMMDD>` day stamp, then `_2`, `_3`, … until the id is free.
 */
function createSessionIdAllocator(
  today: string,
  preserved: Session[],
): (baseId: string) => string {
  const usedIds = new Set<string>(preserved.map((s) => s.id));
  const dayStamp = today.replace(/-/g, '');

  return (baseId: string): string => {
    if (!usedIds.has(baseId)) {
      usedIds.add(baseId);
      return baseId;
    }
    const stamped = `${baseId}_${dayStamp}`;
    if (!usedIds.has(stamped)) {
      usedIds.add(stamped);
      return stamped;
    }
    let suffix = 2;
    while (usedIds.has(`${stamped}_${suffix}`)) suffix += 1;
    const unique = `${stamped}_${suffix}`;
    usedIds.add(unique);
    return unique;
  };
}

/**
 * Deterministic, pure schedule generator. No clocks, no randomness: the same
 * input always produces the same output.
 */
export function generateSchedule(input: GenerateScheduleInput): Session[] {
  const { topics, sessions, checkIns, today, settings } = input;
  const horizonDays = input.horizonDays ?? DEFAULT_HORIZON_DAYS;
  const energy: Energy = input.energy ?? 'medium';
  const horizonEnd = addDays(today, horizonDays);

  // Keep sessions that are already done or belong to the past. Everything
  // else (incomplete today/future sessions) is discarded and regenerated.
  const preserved = sessions.filter((s) => s.completed || s.date < today);

  // Every returned session must have a unique id: kept records are never
  // altered, so planned sessions resolve any collision deterministically.
  const allocateId = createSessionIdAllocator(today, preserved);

  // A preserved session that already carries a repairFor link (completed or
  // not) owns that check-in: the repair must not be scheduled again.
  const preservedRepairIds = new Set<string>();
  for (const s of preserved) {
    if (s.repairFor !== undefined) preservedRepairIds.add(s.repairFor);
  }

  const activeTopics = topics.filter((t) => !t.archived && t.examDate >= today);
  const activeById = new Map(activeTopics.map((t) => [t.id, t]));

  const candidates: Candidate[] = [];

  // Regular learn / revisit candidates.
  for (const topic of activeTopics) {
    const topicSessions = sessions.filter((s) => s.topicId === topic.id);
    const completedLearns = topicSessions.filter(
      (s) => s.kind === 'learn' && s.completed,
    );

    if (completedLearns.length > 0) {
      const anchorDate = completedLearns.reduce(
        (latest, s) => (s.date > latest ? s.date : latest),
        completedLearns[0].date,
      );
      const gaps = getRevisitGaps(topic.difficulty, topic.confidence);
      const completedRegular = topicSessions.filter(
        (s) => s.kind === 'revisit' && s.completed && !s.repairFor,
      ).length;

      for (let i = completedRegular; i < REVISIT_PASS_COUNT; i += 1) {
        const target = addDays(anchorDate, gaps[i]);
        const earliest = target < today ? today : target;
        if (earliest > topic.examDate || earliest > horizonEnd) break;
        const pass = i + 2; // passes 2, 3, 4
        candidates.push({
          id: allocateId(`ses_${topic.id}_revisit_${pass}`),
          topic,
          kind: 'revisit',
          pass,
          earliest,
          target,
          isRepair: false,
          priorityScore: priorityScoreOf(topic),
        });
      }
    } else if (today <= topic.examDate && today <= horizonEnd) {
      candidates.push({
        id: allocateId(`ses_${topic.id}_learn_1`),
        topic,
        kind: 'learn',
        pass: 1,
        earliest: today,
        isRepair: false,
        priorityScore: priorityScoreOf(topic),
      });
    }
  }

  // Repair candidates from recall check-ins.
  for (const checkIn of checkIns) {
    const topic = activeById.get(checkIn.topicId);
    if (!topic) continue;
    if (preservedRepairIds.has(checkIn.id)) continue;
    const delay = REPAIR_DELAYS[checkIn.recall];
    if (delay === undefined) continue; // nailed (or unknown) recalls never need a repair
    const due = addDays(checkIn.date, delay);
    const earliest = due < today ? today : due;
    if (earliest > topic.examDate || earliest > horizonEnd) continue;
    candidates.push({
      id: allocateId(`ses_repair_${checkIn.id}`),
      topic,
      kind: 'revisit',
      pass: 0,
      earliest,
      repairFor: checkIn.id,
      isRepair: true,
      priorityScore: priorityScoreOf(topic),
    });
  }

  // Placement day by day.
  let remaining = candidates;
  const planned: Session[] = [];

  const usedTopicsByDate = new Map<string, Set<string>>();
  const preservedCountByDate = new Map<string, number>();
  for (const s of preserved) {
    const used = usedTopicsByDate.get(s.date) ?? new Set<string>();
    used.add(s.topicId);
    usedTopicsByDate.set(s.date, used);
    preservedCountByDate.set(s.date, (preservedCountByDate.get(s.date) ?? 0) + 1);
  }

  const duration = getBlockDuration(energy);
  const capacity = getBlockCount(settings.dailyMinutes, energy);
  const dayStartMinute = timeStringToMinutes(settings.startTime);
  const allowedStudyDays = new Set(
    settings.studyDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  );

  for (let offset = 0; offset <= horizonDays; offset += 1) {
    const day = addDays(today, offset);

    // Study-day check: an empty list means every day is a study day.
    if (allowedStudyDays.size > 0 && !allowedStudyDays.has(dayOfWeek(day))) continue;

    const usedTopics = usedTopicsByDate.get(day) ?? new Set<string>();
    usedTopicsByDate.set(day, usedTopics);

    const eligible = remaining.filter(
      (c) => c.earliest <= day && day <= c.topic.examDate && !usedTopics.has(c.topic.id),
    );
    if (eligible.length === 0) continue;

    // 0 = repair, 1 = overdue revisit, 2 = normal revisit, 3 = first learn.
    const tierOf = (c: Candidate): number => {
      if (c.isRepair) return 0;
      if (c.kind === 'revisit') {
        return (c.target ?? c.earliest) < day ? 1 : 2;
      }
      return 3;
    };

    const compareCandidates = (a: Candidate, b: Candidate): number => {
      const tierDiff = tierOf(a) - tierOf(b);
      if (tierDiff !== 0) return tierDiff;
      if (a.priorityScore !== b.priorityScore) return b.priorityScore - a.priorityScore;
      const nameDiff = a.topic.name.localeCompare(b.topic.name);
      if (nameDiff !== 0) return nameDiff;
      const topicIdDiff = a.topic.id.localeCompare(b.topic.id);
      if (topicIdDiff !== 0) return topicIdDiff;
      if (a.pass !== b.pass) return a.pass - b.pass;
      return a.id.localeCompare(b.id);
    };

    const bySubject = new Map<string, Candidate[]>();
    for (const c of eligible) {
      const list = bySubject.get(c.topic.subject) ?? [];
      list.push(c);
      bySubject.set(c.topic.subject, list);
    }
    const subjectKeys = [...bySubject.keys()].sort((a, b) => a.localeCompare(b));
    for (const key of subjectKeys) bySubject.get(key)!.sort(compareCandidates);

    // Preserved sessions already on this date keep their slots and count
    // toward the daily capacity, so regenerated sessions flow after them.
    const preservedOnDay = preservedCountByDate.get(day) ?? 0;
    const remainingCapacity = Math.max(0, capacity - preservedOnDay);

    let placedToday = 0;
    const placedIds = new Set<string>();
    let dayFull = false;
    let progress = true;

    // Round-robin: one pick per subject before any subject gets a second
    // pick, cycling through the sorted eligible subject keys. A block is only
    // placed when it finishes by midnight; once the next slot would cross
    // midnight, no more sessions are placed today and the rest spill forward.
    while (!dayFull && placedToday < remainingCapacity && progress) {
      progress = false;
      for (const subject of subjectKeys) {
        if (placedToday >= remainingCapacity) break;

        const startMinute =
          dayStartMinute +
          (preservedOnDay + placedToday) * (duration + SESSION_GAP_MINUTES);
        if (startMinute + duration > MINUTES_PER_DAY) {
          dayFull = true;
          break;
        }

        const queue = bySubject.get(subject)!;
        const pick = queue.find(
          (c) => !placedIds.has(c.id) && !usedTopics.has(c.topic.id),
        );
        if (!pick) continue;

        placedIds.add(pick.id);
        usedTopics.add(pick.topic.id);

        const session: Session = {
          id: pick.id,
          topicId: pick.topic.id,
          date: day,
          startMinute,
          duration,
          kind: pick.kind,
          pass: pick.pass,
          completed: false,
        };
        if (pick.repairFor !== undefined) session.repairFor = pick.repairFor;

        planned.push(session);
        placedToday += 1;
        progress = true;
      }
    }

    if (placedIds.size > 0) {
      remaining = remaining.filter((c) => !placedIds.has(c.id));
    }
  }

  return [...preserved, ...planned].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
    return a.id.localeCompare(b.id);
  });
}

/** Aggregate study statistics over completed sessions only. */
export function getStudyStats(sessions: Session[], _today?: string): StudyStats {
  const completed = sessions.filter((s) => s.completed);
  let totalMinutes = 0;
  let nailed = 0;
  let shaky = 0;
  let again = 0;
  const activeDays = new Set<string>();

  for (const s of completed) {
    totalMinutes += s.actualMinutes ?? s.duration;
    activeDays.add(s.date);
    if (s.recall === 'nailed') nailed += 1;
    else if (s.recall === 'shaky') shaky += 1;
    else if (s.recall === 'again') again += 1;
  }

  const recallCount = nailed + shaky + again;
  return {
    sessionsCompleted: completed.length,
    totalMinutes,
    recallRate: recallCount === 0 ? null : Math.round((100 * nailed) / recallCount),
    nailed,
    shaky,
    again,
    activeDays: activeDays.size,
  };
}

export interface SubjectProgress {
  subject: string;
  topics: number;
  completed: number;
  planned: number;
  avgConfidence: number;
}

/**
 * Per-subject progress for active topics, sorted by subject. `planned` counts
 * every revisit-kind session (including repairs); `completed` counts the
 * completed revisits; `avgConfidence` is rounded to one decimal.
 */
export function getSubjectProgress(
  topics: Topic[],
  sessions: Session[],
  _checkIns: CheckIn[],
): SubjectProgress[] {
  interface Bucket {
    topics: number;
    confidenceSum: number;
    planned: number;
    completed: number;
  }

  const buckets = new Map<string, Bucket>();
  const subjectByTopicId = new Map<string, string>();

  for (const topic of topics) {
    if (topic.archived) continue;
    subjectByTopicId.set(topic.id, topic.subject);
    const bucket = buckets.get(topic.subject) ?? {
      topics: 0,
      confidenceSum: 0,
      planned: 0,
      completed: 0,
    };
    bucket.topics += 1;
    bucket.confidenceSum += topic.confidence;
    buckets.set(topic.subject, bucket);
  }

  for (const session of sessions) {
    if (session.kind !== 'revisit') continue;
    const subject = subjectByTopicId.get(session.topicId);
    if (subject === undefined) continue; // archived or unknown topic
    const bucket = buckets.get(subject)!;
    bucket.planned += 1;
    if (session.completed) bucket.completed += 1;
  }

  return [...buckets.entries()]
    .map(([subject, bucket]) => ({
      subject,
      topics: bucket.topics,
      completed: bucket.completed,
      planned: bucket.planned,
      avgConfidence:
        Math.round((bucket.confidenceSum / bucket.topics) * 10) / 10,
    }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/**
 * Nearest upcoming exam among active topics on/after `today`. Ties break by
 * lower confidence first, then name, then id. Returns null when none remains.
 */
export function getNextExam(topics: Topic[], today: string): Topic | null {
  const upcoming = topics.filter((t) => !t.archived && t.examDate >= today);
  if (upcoming.length === 0) return null;

  return [...upcoming].sort((a, b) => {
    if (a.examDate !== b.examDate) return a.examDate < b.examDate ? -1 : 1;
    if (a.confidence !== b.confidence) return a.confidence - b.confidence;
    const nameDiff = a.name.localeCompare(b.name);
    if (nameDiff !== 0) return nameDiff;
    return a.id.localeCompare(b.id);
  })[0];
}

/**
 * Immutable confidence update after a recall check-in:
 * nailed +1, shaky −1, again −2, clamped to 1..5.
 */
export function updateConfidenceAfterRecall(topic: Topic, recall: Recall): Topic {
  const delta = recall === 'nailed' ? 1 : recall === 'shaky' ? -1 : -2;
  const confidence = clamp(topic.confidence + delta, 1, 5) as Confidence;
  return { ...topic, confidence };
}
