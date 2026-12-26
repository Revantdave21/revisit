import { describe, expect, it } from 'vitest';
import type { AppState, CheckIn, Session, Settings, Topic } from '../types';
import {
  DEFAULT_HORIZON_DAYS,
  ENERGY_FACTORS,
  SESSION_DURATIONS,
  generateSchedule,
  getBlockCount,
  getBlockDuration,
  getNextExam,
  getRevisitGaps,
  getStudyStats,
  getSubjectProgress,
  updateConfidenceAfterRecall,
} from './engine';
import { dayOfWeek } from './dates';
import { parseAppStateJson, validateAppState } from './validation';

type ScheduleSettings = Pick<Settings, 'dailyMinutes' | 'startTime' | 'studyDays'>;

const BASE_SETTINGS: ScheduleSettings = {
  dailyMinutes: 50,
  startTime: '09:00',
  studyDays: [],
};

function makeTopic(partial: Partial<Topic> & Pick<Topic, 'id'>): Topic {
  return {
    name: partial.id,
    subject: 'Math',
    examDate: '2026-12-31',
    difficulty: 3,
    confidence: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function makeSession(
  partial: Partial<Session> & Pick<Session, 'id' | 'topicId' | 'date'>,
): Session {
  return {
    startMinute: 540,
    duration: 25,
    kind: 'learn',
    pass: 1,
    completed: false,
    ...partial,
  };
}

function makeCheckIn(partial: Partial<CheckIn> & Pick<CheckIn, 'id' | 'topicId' | 'date'>): CheckIn {
  return { recall: 'again', minutes: 25, ...partial };
}

describe('constants and block sizing', () => {
  it('exposes the session duration and energy factor tables', () => {
    expect(SESSION_DURATIONS).toEqual({ light: 15, medium: 25, deep: 35 });
    expect(ENERGY_FACTORS).toEqual({ light: 0.7, medium: 1, deep: 1.3 });
  });

  it('getBlockDuration returns the duration for each energy level and defaults to medium', () => {
    expect(getBlockDuration('light')).toBe(15);
    expect(getBlockDuration('medium')).toBe(25);
    expect(getBlockDuration('deep')).toBe(35);
    expect(getBlockDuration()).toBe(25);
  });

  it('getBlockCount fits dailyMinutes * factor into blocks, clamped to 1..8', () => {
    expect(getBlockCount(50)).toBe(2); // 50 / 25
    expect(getBlockCount(50, 'medium')).toBe(2);
    expect(getBlockCount(50, 'light')).toBe(2); // round(35 / 15) = round(2.33) = 2
    expect(getBlockCount(50, 'deep')).toBe(2); // round(65 / 35) = round(1.86) = 2
    expect(getBlockCount(100, 'deep')).toBe(4); // round(130 / 35) = round(3.71) = 4
    expect(getBlockCount(100, 'light')).toBe(5); // round(70 / 15) = round(4.67) = 5
    expect(getBlockCount(120, 'light')).toBe(6); // round(84 / 15) = round(5.6) = 6
    expect(getBlockCount(25, 'medium')).toBe(1);
    expect(getBlockCount(38, 'medium')).toBe(2); // round(1.52) = 2
  });

  it('getBlockCount never returns fewer than 1 or more than 8 blocks', () => {
    expect(getBlockCount(0)).toBe(1);
    expect(getBlockCount(10)).toBe(1);
    expect(getBlockCount(500, 'deep')).toBe(8);
    expect(getBlockCount(1000, 'deep')).toBe(8);
    expect(getBlockCount(600, 'light')).toBe(8);
  });
});

describe('getRevisitGaps', () => {
  const cases: Array<[difficulty: number, confidence: number, expected: [number, number, number]]> = [
    [3, 3, [1, 2, 5]],
    [3, 4, [1, 2, 5]],
    [3, 5, [1, 2, 5]],
    [1, 5, [1, 2, 5]],
    [2, 2, [1, 2, 5]],
    [4, 4, [1, 2, 5]],
    [5, 3, [2, 4, 9]],
    [3, 2, [2, 4, 9]],
    [3, 1, [2, 4, 9]],
    [5, 1, [3, 7, 14]],
    [3, 0, [3, 7, 14]], // difference 3 -> base 3 (out-of-range confidence)
    [5, 2, [3, 7, 14]],
    [6, 1, [4, 9, 18]], // base clamps at 4
    [5, 0, [4, 9, 18]], // raw base 4
    [10, 1, [4, 9, 18]], // raw base rounds past 4 -> clamped
  ];

  it.each(cases)('difficulty %i with confidence %i gives %j', (difficulty, confidence, expected) => {
    expect(getRevisitGaps(difficulty, confidence)).toEqual(expected);
  });

  it('always returns three whole, positive, increasing gaps', () => {
    for (let difficulty = 1; difficulty <= 5; difficulty += 1) {
      for (let confidence = 1; confidence <= 5; confidence += 1) {
        const gaps = getRevisitGaps(difficulty, confidence);
        expect(gaps).toHaveLength(3);
        for (const gap of gaps) {
          expect(Number.isInteger(gap)).toBe(true);
          expect(gap).toBeGreaterThanOrEqual(1);
        }
        expect(gaps[0]).toBeLessThan(gaps[1]);
        expect(gaps[1]).toBeLessThan(gaps[2]);
      }
    }
  });

  it('lengthens the first gap as confidence drops relative to difficulty', () => {
    expect(getRevisitGaps(3, 3)[0]).toBe(1);
    expect(getRevisitGaps(3, 2)[0]).toBe(2);
    expect(getRevisitGaps(3, 1)[0]).toBe(2);
    expect(getRevisitGaps(5, 1)[0]).toBe(3);
    expect(getRevisitGaps(10, 1)[0]).toBe(4);
  });
});

describe('generateSchedule — new topics and basics', () => {
  it('schedules a single learn session today for a topic with no history', () => {
    const input = {
      topics: [makeTopic({ id: 't1', name: 'Algebra' })],
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    };
    const result = generateSchedule(input);
    expect(result).toEqual([
      {
        id: 'ses_t1_learn_1',
        topicId: 't1',
        date: '2026-03-02',
        startMinute: 540,
        duration: 25,
        kind: 'learn',
        pass: 1,
        completed: false,
      },
    ]);
    expect(Object.keys(result[0]).sort()).toEqual(
      ['completed', 'date', 'duration', 'id', 'kind', 'pass', 'startMinute', 'topicId'].sort(),
    );
  });

  it('adds no extra optional fields to planned sessions', () => {
    const result = generateSchedule({
      topics: [makeTopic({ id: 't1' })],
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
      energy: 'deep',
    });
    expect(result).toHaveLength(1);
    expect(result[0]).not.toHaveProperty('repairFor');
    expect(result[0]).not.toHaveProperty('completedAt');
    expect(result[0]).not.toHaveProperty('recall');
    expect(result[0]).not.toHaveProperty('actualMinutes');
    expect(result[0]).not.toHaveProperty('started');
  });

  it('uses the energy duration and start time for planned sessions', () => {
    const result = generateSchedule({
      topics: [
        makeTopic({ id: 'd1', name: 'Deep', difficulty: 3, confidence: 3 }),
        makeTopic({ id: 'd2', name: 'Deep2', difficulty: 3, confidence: 3 }),
      ],
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'deep',
      settings: { dailyMinutes: 40, startTime: '08:30', studyDays: [] },
    });
    // deep: round(40 * 1.3 / 35) = round(1.49) = 1 block per day
    expect(result).toEqual([
      {
        id: 'ses_d1_learn_1',
        topicId: 'd1',
        date: '2026-03-02',
        startMinute: 510,
        duration: 35,
        kind: 'learn',
        pass: 1,
        completed: false,
      },
      {
        id: 'ses_d2_learn_1',
        topicId: 'd2',
        date: '2026-03-03',
        startMinute: 510,
        duration: 35,
        kind: 'learn',
        pass: 1,
        completed: false,
      },
    ]);
  });

  it('is deterministic and does not mutate its input', () => {
    const input = {
      topics: [
        makeTopic({ id: 'a', name: 'Alpha', subject: 'Math', difficulty: 4, confidence: 2 }),
        makeTopic({ id: 'b', name: 'Beta', subject: 'Physics', difficulty: 2, confidence: 4 }),
      ],
      sessions: [makeSession({ id: 'old', topicId: 'a', date: '2026-02-20' })],
      checkIns: [makeCheckIn({ id: 'c1', topicId: 'a', date: '2026-02-25', recall: 'shaky' })],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    };
    const snapshot = JSON.parse(JSON.stringify(input));
    const first = generateSchedule(input);
    const second = generateSchedule(input);
    expect(second).toEqual(first);
    expect(input).toEqual(snapshot);
  });

  it('returns an empty schedule when there are no active topics', () => {
    expect(
      generateSchedule({
        topics: [],
        sessions: [],
        checkIns: [],
        today: '2026-03-02',
        settings: BASE_SETTINGS,
      }),
    ).toEqual([]);
  });
});

describe('generateSchedule — revisit spacing', () => {
  it('schedules all three revisit passes on the exact gap dates (gaps [1, 2, 5])', () => {
    const topic = makeTopic({ id: 't1', name: 'Algebra', difficulty: 3, confidence: 3 });
    const learn = makeSession({
      id: 'ses_t1_learn_1',
      topicId: 't1',
      date: '2026-03-01',
      completed: true,
      completedAt: '2026-03-01T09:25:00.000Z',
      recall: 'nailed',
      actualMinutes: 25,
    });
    const result = generateSchedule({
      topics: [topic],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-02',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result).toEqual([
      learn,
      {
        id: 'ses_t1_revisit_2',
        topicId: 't1',
        date: '2026-03-02',
        startMinute: 540,
        duration: 25,
        kind: 'revisit',
        pass: 2,
        completed: false,
      },
      {
        id: 'ses_t1_revisit_3',
        topicId: 't1',
        date: '2026-03-03',
        startMinute: 540,
        duration: 25,
        kind: 'revisit',
        pass: 3,
        completed: false,
      },
      {
        id: 'ses_t1_revisit_4',
        topicId: 't1',
        date: '2026-03-06',
        startMinute: 540,
        duration: 25,
        kind: 'revisit',
        pass: 4,
        completed: false,
      },
    ]);
  });

  it('dates revisits from the learn session even when it is in the future relative to today', () => {
    // Today precedes the completed learn date; targets stay anchored on it.
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-05', completed: true });
    const result = generateSchedule({
      topics: [topic],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-02',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-06'],
      [3, '2026-03-07'],
      [4, '2026-03-10'],
    ]);
  });

  it('uses the latest completed learn session as the anchor', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const oldLearn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-01', completed: true });
    const recentLearn = makeSession({ id: 'ses_t1_learn_extra', topicId: 't1', date: '2026-03-01', completed: true });
    const result = generateSchedule({
      topics: [topic],
      sessions: [oldLearn, recentLearn],
      checkIns: [],
      today: '2026-03-01',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-02'],
      [3, '2026-03-03'],
      [4, '2026-03-06'],
    ]);
  });

  it('uses [2, 4, 9] and [3, 7, 14] gaps for lower confidence', () => {
    const learn = (topicId: string, date: string) =>
      makeSession({ id: `ses_${topicId}_learn_1`, topicId, date, completed: true });

    const mid = generateSchedule({
      topics: [makeTopic({ id: 'mid', difficulty: 3, confidence: 2 })],
      sessions: [learn('mid', '2026-03-01')],
      checkIns: [],
      today: '2026-03-01',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
      horizonDays: 20,
    });
    expect(mid.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-03'],
      [3, '2026-03-05'],
      [4, '2026-03-10'],
    ]);

    const low = generateSchedule({
      topics: [makeTopic({ id: 'low', difficulty: 5, confidence: 1 })],
      sessions: [learn('low', '2026-03-01')],
      checkIns: [],
      today: '2026-03-01',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
      horizonDays: 20,
    });
    expect(low.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-04'],
      [3, '2026-03-08'],
      [4, '2026-03-15'],
    ]);
  });

  it('continues from the number of completed regular revisits', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const sessions: Session[] = [
      makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-01', completed: true }),
      makeSession({
        id: 'ses_t1_revisit_2',
        topicId: 't1',
        date: '2026-03-02',
        kind: 'revisit',
        pass: 2,
        completed: true,
      }),
    ];
    const result = generateSchedule({
      topics: [topic],
      sessions,
      checkIns: [],
      today: '2026-03-03',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result.filter((s) => !s.completed).map((s) => [s.id, s.pass, s.date])).toEqual([
      ['ses_t1_revisit_3', 3, '2026-03-03'],
      ['ses_t1_revisit_4', 4, '2026-03-06'],
    ]);

    sessions.push(
      makeSession({
        id: 'ses_t1_revisit_3',
        topicId: 't1',
        date: '2026-03-03',
        kind: 'revisit',
        pass: 3,
        completed: true,
      }),
    );
    const later = generateSchedule({
      topics: [topic],
      sessions,
      checkIns: [],
      today: '2026-03-04',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(later.filter((s) => !s.completed).map((s) => [s.id, s.pass, s.date])).toEqual([
      ['ses_t1_revisit_4', 4, '2026-03-06'],
    ]);
  });

  it('does not create revisits for a topic with only an incomplete learn session', () => {
    const topic = makeTopic({ id: 't1' });
    const skippedLearn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-25' });
    const result = generateSchedule({
      topics: [topic],
      sessions: [skippedLearn],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    });
    // Past incomplete session is preserved untouched; the fresh learn's
    // canonical id collides with it, so it gets the deterministic day-stamped id.
    expect(result).toEqual([
      skippedLearn,
      {
        id: 'ses_t1_learn_1_20260302',
        topicId: 't1',
        date: '2026-03-02',
        startMinute: 540,
        duration: 25,
        kind: 'learn',
        pass: 1,
        completed: false,
      },
    ]);
    expect(new Set(result.map((s) => s.id)).size).toBe(result.length);
  });

  it('stops generating passes once all three revisits are completed', () => {
    const topic = makeTopic({ id: 't1' });
    const sessions: Session[] = [
      makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-01', completed: true }),
      makeSession({ id: 'ses_t1_revisit_2', topicId: 't1', date: '2026-02-02', kind: 'revisit', pass: 2, completed: true }),
      makeSession({ id: 'ses_t1_revisit_3', topicId: 't1', date: '2026-02-03', kind: 'revisit', pass: 3, completed: true }),
      makeSession({ id: 'ses_t1_revisit_4', topicId: 't1', date: '2026-02-06', kind: 'revisit', pass: 4, completed: true }),
    ];
    const result = generateSchedule({
      topics: [topic],
      sessions,
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    });
    expect(result).toEqual(sessions);
  });

  it('does not count repair revisits toward completed regular revisits', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const sessions: Session[] = [
      makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-01', completed: true }),
      makeSession({
        id: 'ses_repair_c1',
        topicId: 't1',
        date: '2026-03-02',
        kind: 'revisit',
        pass: 0,
        completed: true,
        recall: 'again',
        repairFor: 'c1',
      }),
    ];
    const result = generateSchedule({
      topics: [topic],
      sessions,
      checkIns: [makeCheckIn({ id: 'c1', topicId: 't1', date: '2026-03-01', recall: 'again' })],
      today: '2026-03-02',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    // All three regular revisits are still generated; the completed repair is not recreated.
    // Anchored on 03-01 with gaps [1, 2, 5], pass 2 is due today (03-02) but the
    // completed repair already occupies t1 today, so it slides to 03-03 and pushes
    // the overdue pass 3 to 03-04; pass 4 lands on its target 03-06.
    expect(result.filter((s) => !s.completed).map((s) => [s.id, s.date])).toEqual([
      ['ses_t1_revisit_2', '2026-03-03'],
      ['ses_t1_revisit_3', '2026-03-04'],
      ['ses_t1_revisit_4', '2026-03-06'],
    ]);
    expect(result.filter((s) => s.repairFor === 'c1')).toHaveLength(1);
  });
});

describe('generateSchedule — same-topic and daily limits', () => {
  it('never plans two sessions for the same topic on one day, even with spare capacity', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-01', completed: true });
    const result = generateSchedule({
      topics: [topic],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-02',
      // 8 blocks per day: plenty of capacity, but only one t1 session per day.
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
      energy: 'deep',
    });
    // All three targets (02-02, 02-03, 02-07) are overdue and clamp to today.
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date, s.startMinute])).toEqual([
      [2, '2026-03-02', 540],
      [3, '2026-03-03', 540],
      [4, '2026-03-04', 540],
    ]);
    const dates = result.filter((s) => !s.completed).map((s) => s.date);
    expect(new Set(dates).size).toBe(dates.length);
  });

  it('fills spare blocks with other topics once the queued candidate shares a topic', () => {
    const topic1 = makeTopic({ id: 't1', name: 'Calculus', subject: 'Math', difficulty: 5, confidence: 1 });
    const topic2 = makeTopic({ id: 't2', name: 'Algebra', subject: 'Math', difficulty: 3, confidence: 3 });
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-20', completed: true });
    const result = generateSchedule({
      topics: [topic1, topic2],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS, // 2 blocks/day at 25 minutes each
    });
    // t1: gaps [3, 7, 14] from 02-20 -> 02-23, 02-27, 03-06.
    expect(result).toEqual([
      learn,
      {
        id: 'ses_t1_revisit_2',
        topicId: 't1',
        date: '2026-03-02',
        startMinute: 540,
        duration: 25,
        kind: 'revisit',
        pass: 2,
        completed: false,
      },
      {
        id: 'ses_t2_learn_1',
        topicId: 't2',
        date: '2026-03-02',
        startMinute: 570,
        duration: 25,
        kind: 'learn',
        pass: 1,
        completed: false,
      },
      {
        id: 'ses_t1_revisit_3',
        topicId: 't1',
        date: '2026-03-03',
        startMinute: 540,
        duration: 25,
        kind: 'revisit',
        pass: 3,
        completed: false,
      },
      {
        id: 'ses_t1_revisit_4',
        topicId: 't1',
        date: '2026-03-06',
        startMinute: 540,
        duration: 25,
        kind: 'revisit',
        pass: 4,
        completed: false,
      },
    ]);
  });

  it('overflows beyond the daily block count onto following days in priority order', () => {
    const topics = [
      makeTopic({ id: 'd', name: 'Delta' }),
      makeTopic({ id: 'a', name: 'Alpha' }),
      makeTopic({ id: 'c', name: 'Charlie' }),
      makeTopic({ id: 'b', name: 'Bravo' }),
    ];
    const settings: ScheduleSettings = { dailyMinutes: 50, startTime: '08:15', studyDays: [] };
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings,
    });
    // Equal priority scores -> name order: Alpha, Bravo, Charlie, Delta; two per day at 08:15 / 08:45.
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['a', '2026-03-02', 495],
      ['b', '2026-03-02', 525],
      ['c', '2026-03-03', 495],
      ['d', '2026-03-03', 525],
    ]);
    expect(result.every((s) => s.duration === 25 && s.kind === 'learn' && s.pass === 1)).toBe(true);
  });

  it('drops overflow sessions that fall beyond the horizon', () => {
    const topics = ['a', 'b', 'c', 'd'].map((id) => makeTopic({ id, name: id.toUpperCase() }));
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      horizonDays: 0,
      settings: BASE_SETTINGS,
    });
    expect(result.map((s) => s.topicId)).toEqual(['a', 'b']);
  });

  it('orders equal-score candidates in one subject by name, then topic id, then pass', () => {
    const topics = [
      makeTopic({ id: 'z', name: 'Same' }),
      makeTopic({ id: 'a', name: 'Same' }),
      makeTopic({ id: 'm', name: 'Another' }),
    ];
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'deep',
      settings: { dailyMinutes: 200, startTime: '09:00', studyDays: [] }, // 7 blocks
    });
    expect(result.map((s) => [s.topicId, s.startMinute])).toEqual([
      ['m', 540], // 'Another' < 'Same'
      ['a', 580], // 'Same' tie -> id 'a' < 'z'
      ['z', 620],
    ]);
  });
});

describe('generateSchedule — interleaving across subjects', () => {
  it('round-robins subjects before giving any subject a second session', () => {
    const topics = [
      makeTopic({ id: 'b1', name: 'Zoology', subject: 'Biology', difficulty: 5, confidence: 1 }),
      makeTopic({ id: 'b2', name: 'Anatomy', subject: 'Biology', difficulty: 3, confidence: 3 }),
      makeTopic({ id: 'c1', name: 'Bonding', subject: 'Chemistry', difficulty: 3, confidence: 3 }),
      makeTopic({ id: 'm1', name: 'Algebra', subject: 'Math', difficulty: 3, confidence: 3 }),
    ];
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] }, // 4 blocks
    });
    // Subject order: Biology, Chemistry, Math. Biology's own queue puts b1
    // (priority 25) ahead of b2 (priority 9), but b2 still goes last because
    // every other subject gets a turn first.
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['b1', '2026-03-02', 540],
      ['c1', '2026-03-02', 570],
      ['m1', '2026-03-02', 600],
      ['b2', '2026-03-02', 630],
    ]);
    expect(result.every((s) => s.duration === 25 && s.completed === false)).toBe(true);
  });

  it('continues the round-robin on the next day when capacity runs out', () => {
    const topics = [
      makeTopic({ id: 'a1', name: 'A1', subject: 'Algebra' }),
      makeTopic({ id: 'a2', name: 'A2', subject: 'Algebra' }),
      makeTopic({ id: 'b1', name: 'B1', subject: 'Biology' }),
      makeTopic({ id: 'b2', name: 'B2', subject: 'Biology' }),
    ];
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS, // 2 blocks/day
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['a1', '2026-03-02', 540],
      ['b1', '2026-03-02', 570],
      ['a2', '2026-03-03', 540],
      ['b2', '2026-03-03', 570],
    ]);
  });

  it('interleaves three subjects with unequal queue lengths', () => {
    const topics = [
      makeTopic({ id: 'm1', name: 'M1', subject: 'Math' }),
      makeTopic({ id: 'm2', name: 'M2', subject: 'Math' }),
      makeTopic({ id: 'm3', name: 'M3', subject: 'Math' }),
      makeTopic({ id: 'p1', name: 'P1', subject: 'Physics' }),
      makeTopic({ id: 'c1', name: 'C1', subject: 'Chemistry' }),
    ];
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] }, // 4 blocks/day
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['c1', '2026-03-02', 540],
      ['m1', '2026-03-02', 570],
      ['p1', '2026-03-02', 600],
      ['m2', '2026-03-02', 630],
      ['m3', '2026-03-03', 540],
    ]);
  });
});

describe('generateSchedule — energy levels', () => {
  const topics = ['T1', 'T2', 'T3', 'T4', 'T5'].map((name) => makeTopic({ id: name.toLowerCase(), name }));

  it('deep energy fits 4 blocks of 35 minutes with 40-minute starts', () => {
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'deep',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] },
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute, s.duration])).toEqual([
      ['t1', '2026-03-02', 540, 35],
      ['t2', '2026-03-02', 580, 35],
      ['t3', '2026-03-02', 620, 35],
      ['t4', '2026-03-02', 660, 35],
      ['t5', '2026-03-03', 540, 35],
    ]);
  });

  it('light energy fits 5 blocks of 15 minutes with 20-minute starts', () => {
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'light',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] },
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute, s.duration])).toEqual([
      ['t1', '2026-03-02', 540, 15],
      ['t2', '2026-03-02', 560, 15],
      ['t3', '2026-03-02', 580, 15],
      ['t4', '2026-03-02', 600, 15],
      ['t5', '2026-03-02', 620, 15],
    ]);
  });

  it('medium energy is the default and gives 4 blocks of 25 minutes at 30-minute starts', () => {
    for (const energy of [undefined, 'medium'] as const) {
      const result = generateSchedule({
        topics,
        sessions: [],
        checkIns: [],
        today: '2026-03-02',
        ...(energy === undefined ? {} : { energy }),
        settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] },
      });
      expect(result.map((s) => [s.topicId, s.date, s.startMinute, s.duration])).toEqual([
        ['t1', '2026-03-02', 540, 25],
        ['t2', '2026-03-02', 570, 25],
        ['t3', '2026-03-02', 600, 25],
        ['t4', '2026-03-02', 630, 25],
        ['t5', '2026-03-03', 540, 25],
      ]);
    }
  });
});

describe('generateSchedule — study days', () => {
  it('skips non-study weekdays and weekends', () => {
    const topics = ['T1', 'T2', 'T3'].map((name) => makeTopic({ id: name.toLowerCase(), name }));
    const result = generateSchedule({
      // 2026-03-03 is a Tuesday.
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-03',
      settings: { dailyMinutes: 25, startTime: '09:00', studyDays: [1, 3, 5] }, // Mon, Wed, Fri
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['t1', '2026-03-04', 540], // Wednesday
      ['t2', '2026-03-06', 540], // Friday
      ['t3', '2026-03-09', 540], // Monday
    ]);
    for (const session of result) {
      expect([1, 3, 5]).toContain(dayOfWeek(session.date));
    }
  });

  it('schedules today when today is a study day', () => {
    const topics = ['T1', 'T2'].map((name) => makeTopic({ id: name.toLowerCase(), name }));
    const result = generateSchedule({
      // 2026-03-02 is a Monday.
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 25, startTime: '09:00', studyDays: [1] },
    });
    expect(result.map((s) => [s.topicId, s.date])).toEqual([
      ['t1', '2026-03-02'],
      ['t2', '2026-03-09'],
    ]);
  });

  it('treats an empty studyDays list as every day of the week, including weekends', () => {
    const topics = ['T1', 'T2', 'T3'].map((name) => makeTopic({ id: name.toLowerCase(), name }));
    const result = generateSchedule({
      // 2026-03-06 is a Friday.
      topics,
      sessions: [],
      checkIns: [],
      today: '2026-03-06',
      settings: { dailyMinutes: 50, startTime: '09:00', studyDays: [] },
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['t1', '2026-03-06', 540],
      ['t2', '2026-03-06', 570],
      ['t3', '2026-03-07', 540], // Saturday
    ]);
    expect(dayOfWeek(result[2].date)).toBe(6);
  });

  it('places nothing when the horizon contains no study day', () => {
    const result = generateSchedule({
      // Tuesday, horizon of 3 days covers Tue-Fri; studyDays only Saturday.
      topics: [makeTopic({ id: 't1' })],
      sessions: [],
      checkIns: [],
      today: '2026-03-03',
      horizonDays: 3,
      settings: { dailyMinutes: 25, startTime: '09:00', studyDays: [6] },
    });
    expect(result).toEqual([]);
  });

  it('applies the study-day calendar to revisits as well', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-06', completed: true }); // Friday
    const result = generateSchedule({
      topics: [topic],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-06',
      // Mon/Wed/Fri; targets are Sat 03-07, Sun 03-08, Wed 03-11.
      settings: { dailyMinutes: 50, startTime: '09:00', studyDays: [1, 3, 5] },
    });
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-09'], // Sat target rolls to Monday
      [3, '2026-03-11'], // Sun target also clamps to Monday 03-09 but shares the topic, so slides to Wednesday
      [4, '2026-03-13'], // Wed 03-11 target is overdue behind pass 3 and slides to Friday
    ]);
  });
});

describe('generateSchedule — exam and horizon cutoffs', () => {
  it('skips topics whose exam date has already passed and allows the exam day itself', () => {
    const result = generateSchedule({
      topics: [
        makeTopic({ id: 'passed', examDate: '2026-03-01' }),
        makeTopic({ id: 'today', examDate: '2026-03-02' }),
      ],
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    });
    expect(result.map((s) => [s.id, s.topicId, s.date])).toEqual([
      ['ses_today_learn_1', 'today', '2026-03-02'],
    ]);
  });

  it('does not generate revisits past the exam date', () => {
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-01', completed: true });
    const result = generateSchedule({
      topics: [makeTopic({ id: 't1', examDate: '2026-03-04', difficulty: 3, confidence: 3 })],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-01',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    // Targets 03-02, 03-03, 03-06: the third is past the exam and the loop stops.
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-02'],
      [3, '2026-03-03'],
    ]);
    expect(result.some((s) => s.pass === 4)).toBe(false);
    expect(result.every((s) => s.date <= '2026-03-04')).toBe(true);
  });

  it('includes a revisit that lands exactly on the exam date', () => {
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-01', completed: true });
    const result = generateSchedule({
      topics: [makeTopic({ id: 't1', examDate: '2026-03-06', difficulty: 3, confidence: 3 })],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-01',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-02'],
      [3, '2026-03-03'],
      [4, '2026-03-06'],
    ]);
  });

  it('stops at a gap that overshoots the exam even when a later gap would not exist anyway', () => {
    // Anchor on 03-05 with exam on 03-06: only pass 2 fits.
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-05', completed: true });
    const result = generateSchedule({
      topics: [makeTopic({ id: 't1', examDate: '2026-03-06', difficulty: 3, confidence: 3 })],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-05',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-06'],
    ]);
  });

  it('never places overdue revisits after the exam date', () => {
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-01', completed: true });
    const result = generateSchedule({
      topics: [makeTopic({ id: 't1', examDate: '2026-03-02', difficulty: 3, confidence: 3 })],
      sessions: [learn],
      checkIns: [],
      today: '2026-03-02',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
      energy: 'deep',
    });
    // All three targets are overdue, but only the exam day itself is left.
    expect(result.filter((s) => !s.completed).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-02'],
    ]);
    expect(result.every((s) => s.date <= '2026-03-02')).toBe(true);
  });

  it('cuts revisits off at the horizon boundary (inclusive)', () => {
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-01', completed: true });
    const run = (horizonDays: number) =>
      generateSchedule({
        topics: [makeTopic({ id: 't1', difficulty: 3, confidence: 3 })],
        sessions: [learn],
        checkIns: [],
        today: '2026-03-01',
        horizonDays,
        settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
      })
        .filter((s) => !s.completed)
        .map((s) => [s.pass, s.date]);

    expect(run(2)).toEqual([
      [2, '2026-03-02'],
      [3, '2026-03-03'], // horizonEnd = 03-03, inclusive
    ]);
    expect(run(4)).toEqual([
      [2, '2026-03-02'],
      [3, '2026-03-03'], // 03-06 is beyond horizonEnd 03-05
    ]);
    expect(run(5)).toEqual([
      [2, '2026-03-02'],
      [3, '2026-03-03'],
      [4, '2026-03-06'], // horizonEnd = 03-06, inclusive
    ]);
  });

  it('ignores archived topics and topics with a past exam, even with history', () => {
    const learnA = makeSession({ id: 'ses_arch_learn_1', topicId: 'arch', date: '2026-02-20', completed: true });
    const learnB = makeSession({ id: 'ses_past_learn_1', topicId: 'past', date: '2026-02-20', completed: true });
    const result = generateSchedule({
      topics: [
        makeTopic({ id: 'arch', archived: true }),
        makeTopic({ id: 'past', examDate: '2026-03-01' }),
      ],
      sessions: [learnA, learnB],
      checkIns: [
        makeCheckIn({ id: 'cArch', topicId: 'arch', date: '2026-03-01', recall: 'again' }),
        makeCheckIn({ id: 'cPast', topicId: 'past', date: '2026-02-28', recall: 'again' }),
      ],
      today: '2026-03-02',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result).toEqual([learnA, learnB]);
  });
});

describe('generateSchedule — repairs from check-ins', () => {
  it('schedules again after 1 day and shaky after 2 days, clamping past due dates to today', () => {
    const topics = [
      makeTopic({ id: 'r1', name: 'R1', subject: 'Math' }),
      makeTopic({ id: 'r2', name: 'R2', subject: 'Physics' }),
      makeTopic({ id: 'r3', name: 'R3', subject: 'Chemistry' }),
      makeTopic({ id: 'r4', name: 'R4', subject: 'Biology' }),
    ];
    const checkIns: CheckIn[] = [
      makeCheckIn({ id: 'cAgain', topicId: 'r1', date: '2026-03-02', recall: 'again' }), // due 03-03
      makeCheckIn({ id: 'cShaky', topicId: 'r2', date: '2026-03-02', recall: 'shaky' }), // due 03-04
      makeCheckIn({ id: 'cPast', topicId: 'r3', date: '2026-02-27', recall: 'again' }), // due 02-28 -> today
      makeCheckIn({ id: 'cFuture', topicId: 'r4', date: '2026-03-05', recall: 'shaky' }), // due 03-07
    ];
    const result = generateSchedule({
      topics,
      sessions: [],
      checkIns,
      today: '2026-03-02',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] }, // 4 blocks/day
    });

    const plan = result.map((s) => [s.id, s.date, s.startMinute]);
    expect(plan).toEqual([
      // Day 03-02: four subjects round-robin; Chemistry's repair sorts ahead of its own learn.
      ['ses_r4_learn_1', '2026-03-02', 540],
      ['ses_repair_cPast', '2026-03-02', 570],
      ['ses_r1_learn_1', '2026-03-02', 600],
      ['ses_r2_learn_1', '2026-03-02', 630],
      // Day 03-03: Chemistry's pending learn goes before Math's repair because
      // round-robin follows sorted subject keys and Chemistry < Math.
      ['ses_r3_learn_1', '2026-03-03', 540],
      ['ses_repair_cAgain', '2026-03-03', 570],
      // Day 03-04: r2's shaky repair is due.
      ['ses_repair_cShaky', '2026-03-04', 540],
      // Day 03-07: future-dated check-in's repair.
      ['ses_repair_cFuture', '2026-03-07', 540],
    ]);

    expect(result.find((s) => s.id === 'ses_repair_cAgain')).toEqual({
      id: 'ses_repair_cAgain',
      topicId: 'r1',
      date: '2026-03-03',
      startMinute: 570,
      duration: 25,
      kind: 'revisit',
      pass: 0,
      completed: false,
      repairFor: 'cAgain',
    });
    expect(result.find((s) => s.id === 'ses_repair_cShaky')?.date).toBe('2026-03-04');
    expect(result.find((s) => s.id === 'ses_repair_cPast')?.date).toBe('2026-03-02');
    expect(result.find((s) => s.id === 'ses_repair_cFuture')?.date).toBe('2026-03-07');
    expect(result.filter((s) => s.kind === 'revisit' && s.pass === 0)).toHaveLength(4);
  });

  it('places at most one session per topic per day when several repairs target the same topic', () => {
    const t1 = makeTopic({ id: 't1' });
    const checkIns: CheckIn[] = [
      makeCheckIn({ id: 'c1', topicId: 't1', date: '2026-03-02', recall: 'again' }), // due 03-03
      makeCheckIn({ id: 'c2', topicId: 't1', date: '2026-03-02', recall: 'again' }), // due 03-03
      makeCheckIn({ id: 'c3', topicId: 't1', date: '2026-03-02', recall: 'shaky' }), // due 03-04
    ];
    const result = generateSchedule({
      topics: [t1],
      sessions: [],
      checkIns,
      today: '2026-03-02',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] },
    });
    expect(result.map((s) => [s.id, s.date, s.startMinute])).toEqual([
      ['ses_t1_learn_1', '2026-03-02', 540],
      ['ses_repair_c1', '2026-03-03', 540],
      ['ses_repair_c2', '2026-03-04', 540],
      ['ses_repair_c3', '2026-03-05', 540],
    ]);
  });

  it('prioritises repairs ahead of overdue revisits and learns within a subject', () => {
    const topics = [
      makeTopic({ id: 'tLearn', name: 'Learn', difficulty: 5, confidence: 1 }),
      makeTopic({ id: 'tOverdue', name: 'Overdue', difficulty: 5, confidence: 3 }),
      makeTopic({ id: 'tRepair', name: 'Repair', difficulty: 4, confidence: 2 }),
    ];
    const sessions: Session[] = [
      makeSession({ id: 'ses_tOverdue_learn_1', topicId: 'tOverdue', date: '2026-02-20', completed: true }),
      makeSession({ id: 'ses_tRepair_learn_1', topicId: 'tRepair', date: '2026-02-25', completed: true }),
    ];
    const checkIns: CheckIn[] = [
      makeCheckIn({ id: 'c1', topicId: 'tRepair', date: '2026-03-01', recall: 'shaky' }), // due 03-03
    ];
    const result = generateSchedule({
      topics,
      sessions,
      checkIns,
      today: '2026-03-02',
      settings: { dailyMinutes: 25, startTime: '09:00', studyDays: [] }, // 1 block/day
    });
    // Gap tables: tOverdue (5,3) -> [2,4,9] from 02-20 -> 02-22, 02-24, 03-01.
    // tRepair (4,2) -> [2,4,9] from 02-25 -> 02-27, 03-01, 03-06.
    expect(result.filter((s) => s.completed)).toEqual(sessions);
    expect(result.filter((s) => !s.completed).map((s) => [s.id, s.date, s.startMinute])).toEqual([
      ['ses_tRepair_revisit_2', '2026-03-02', 540], // overdue revisit (priority 16) beats tOverdue (15)
      ['ses_repair_c1', '2026-03-03', 540], // repair tier wins the day it is due
      ['ses_tRepair_revisit_3', '2026-03-04', 540],
      ['ses_tOverdue_revisit_2', '2026-03-05', 540],
      ['ses_tOverdue_revisit_3', '2026-03-06', 540], // overdue tier 1 beats tRepair pass 4 (normal, tier 2)
      ['ses_tRepair_revisit_4', '2026-03-07', 540], // now overdue too (tier 1): priority 16 beats tOverdue's 15
      ['ses_tOverdue_revisit_4', '2026-03-08', 540],
      ['ses_tLearn_learn_1', '2026-03-09', 540], // learn tier goes last
    ]);
    const repair = result.find((s) => s.id === 'ses_repair_c1');
    expect(repair).toEqual({
      id: 'ses_repair_c1',
      topicId: 'tRepair',
      date: '2026-03-03',
      startMinute: 540,
      duration: 25,
      kind: 'revisit',
      pass: 0,
      completed: false,
      repairFor: 'c1',
    });
    expect(result).toHaveLength(10);
  });

  it('does not recreate a repair when a preserved session (completed or past) already exists for the check-in', () => {
    const topics = [
      makeTopic({ id: 'tA', name: 'Alpha', subject: 'Algebra' }),
      makeTopic({ id: 'tB', name: 'Beta', subject: 'Biology' }),
      makeTopic({ id: 'tC', name: 'Gamma', subject: 'Chemistry' }),
    ];
    const doneRepair = makeSession({
      id: 'ses_repair_cDone',
      topicId: 'tA',
      date: '2026-03-01',
      kind: 'revisit',
      pass: 0,
      completed: true,
      recall: 'shaky',
      actualMinutes: 25,
      repairFor: 'cDone',
    });
    const pastIncompleteRepair = makeSession({
      id: 'ses_repair_cPastIncomplete',
      topicId: 'tB',
      date: '2026-02-28',
      startMinute: 600,
      kind: 'revisit',
      pass: 0,
      repairFor: 'cPastIncomplete',
    });
    const staleFutureRepair = makeSession({
      id: 'ses_repair_cFutureIncomplete',
      topicId: 'tB',
      date: '2026-03-03',
      startMinute: 600,
      kind: 'revisit',
      pass: 0,
      repairFor: 'cFutureIncomplete',
    });
    const checkIns: CheckIn[] = [
      makeCheckIn({ id: 'cDone', topicId: 'tA', date: '2026-02-27', recall: 'shaky' }), // due 03-01
      makeCheckIn({ id: 'cPastIncomplete', topicId: 'tB', date: '2026-02-27', recall: 'again' }), // due 02-28
      makeCheckIn({ id: 'cFutureIncomplete', topicId: 'tB', date: '2026-03-01', recall: 'shaky' }), // due 03-03
      makeCheckIn({ id: 'cNew', topicId: 'tB', date: '2026-03-02', recall: 'again' }), // due 03-03
      makeCheckIn({ id: 'cNailed', topicId: 'tC', date: '2026-03-02', recall: 'nailed' as CheckIn['recall'] }),
    ];
    const result = generateSchedule({
      topics,
      sessions: [doneRepair, pastIncompleteRepair, staleFutureRepair],
      checkIns,
      today: '2026-03-02',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] }, // 4 blocks/day
    });

    expect(result.map((s) => [s.id, s.date, s.startMinute, s.completed])).toEqual([
      ['ses_repair_cPastIncomplete', '2026-02-28', 600, false], // preserved as-is
      ['ses_repair_cDone', '2026-03-01', 540, true], // preserved completed repair
      ['ses_tA_learn_1', '2026-03-02', 540, false],
      ['ses_tB_learn_1', '2026-03-02', 570, false],
      ['ses_tC_learn_1', '2026-03-02', 600, false],
      ['ses_repair_cFutureIncomplete', '2026-03-03', 540, false], // stale copy replaced by fresh schedule
      ['ses_repair_cNew', '2026-03-04', 540, false], // blocked on 03-03 by the other tB repair
    ]);

    // Preserved sessions are the exact original records.
    expect(result.find((s) => s.id === 'ses_repair_cDone')).toEqual(doneRepair);
    expect(result.find((s) => s.id === 'ses_repair_cPastIncomplete')).toEqual(pastIncompleteRepair);
    // The stale future repair was discarded and regenerated with fresh fields only.
    expect(result.find((s) => s.id === 'ses_repair_cFutureIncomplete')).toEqual({
      id: 'ses_repair_cFutureIncomplete',
      topicId: 'tB',
      date: '2026-03-03',
      startMinute: 540,
      duration: 25,
      kind: 'revisit',
      pass: 0,
      completed: false,
      repairFor: 'cFutureIncomplete',
    });
    expect(result.filter((s) => s.repairFor === 'cDone')).toHaveLength(1);
    expect(result.filter((s) => s.repairFor === 'cPastIncomplete')).toHaveLength(1);
    expect(result.filter((s) => s.repairFor === 'cFutureIncomplete')).toHaveLength(1);
    expect(result.filter((s) => s.repairFor === 'cNew')).toHaveLength(1);
    expect(result.some((s) => s.repairFor === 'cNailed')).toBe(false);
    expect(result.some((s) => s.id === 'ses_repair_cNailed')).toBe(false);
  });

  it('skips repairs beyond the exam date or horizon, including the exact boundaries', () => {
    const topics = [
      makeTopic({ id: 'tA', name: 'Alpha', examDate: '2026-03-05', difficulty: 3, confidence: 3 }),
      makeTopic({ id: 'tB', name: 'Beta', examDate: '2026-12-31', difficulty: 3, confidence: 3 }),
      makeTopic({ id: 'tC', name: 'Gamma', examDate: '2026-12-31', archived: true }),
      makeTopic({ id: 'tD', name: 'Delta', examDate: '2026-03-01', difficulty: 3, confidence: 3 }),
    ];
    const sessions: Session[] = [
      makeSession({ id: 'ses_tA_learn_1', topicId: 'tA', date: '2026-03-01', completed: true }),
      makeSession({ id: 'ses_tB_learn_1', topicId: 'tB', date: '2026-03-01', completed: true }),
    ];
    const checkIns: CheckIn[] = [
      makeCheckIn({ id: 'cExamDay', topicId: 'tA', date: '2026-03-03', recall: 'shaky' }), // due 03-05 = exam
      makeCheckIn({ id: 'cBeyondExam', topicId: 'tA', date: '2026-03-04', recall: 'shaky' }), // due 03-06 > exam
      makeCheckIn({ id: 'cHorizonEdge', topicId: 'tB', date: '2026-03-03', recall: 'shaky' }), // due 03-05 = horizonEnd
      makeCheckIn({ id: 'cBeyondHorizon', topicId: 'tB', date: '2026-03-04', recall: 'shaky' }), // due 03-06 > horizonEnd
      makeCheckIn({ id: 'cArchived', topicId: 'tC', date: '2026-03-02', recall: 'again' }),
      makeCheckIn({ id: 'cPastTopic', topicId: 'tD', date: '2026-02-28', recall: 'again' }),
    ];
    const result = generateSchedule({
      topics,
      sessions,
      checkIns,
      today: '2026-03-02',
      horizonDays: 3, // horizonEnd = 2026-03-05
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] }, // 4 blocks/day
    });

    expect(result.filter((s) => !s.completed).map((s) => [s.id, s.topicId, s.date, s.startMinute])).toEqual([
      ['ses_tA_revisit_2', 'tA', '2026-03-02', 540],
      ['ses_tB_revisit_2', 'tB', '2026-03-02', 570],
      ['ses_tA_revisit_3', 'tA', '2026-03-03', 540],
      ['ses_tB_revisit_3', 'tB', '2026-03-03', 570],
      ['ses_repair_cExamDay', 'tA', '2026-03-05', 540],
      ['ses_repair_cHorizonEdge', 'tB', '2026-03-05', 570],
    ]);
    // tA's 4th revisit (03-06) is cut by the exam, tB's by the horizon.
    expect(result.some((s) => s.pass === 4)).toBe(false);
    expect(result.some((s) => s.repairFor === 'cBeyondExam')).toBe(false);
    expect(result.some((s) => s.repairFor === 'cBeyondHorizon')).toBe(false);
    expect(result.some((s) => s.repairFor === 'cArchived')).toBe(false);
    expect(result.some((s) => s.repairFor === 'cPastTopic')).toBe(false);
    expect(result.filter((s) => s.completed)).toEqual(sessions);
    expect(result.every((s) => s.date <= '2026-03-05')).toBe(true);
  });

  it('ignores check-ins for unknown topics', () => {
    const result = generateSchedule({
      topics: [],
      sessions: [],
      checkIns: [makeCheckIn({ id: 'cGhost', topicId: 'ghost', date: '2026-03-01' })],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    });
    expect(result).toEqual([]);
  });
});

describe('generateSchedule — preserving existing work', () => {
  it('keeps completed and past sessions while regenerating incomplete sessions dated today or later', () => {
    const t1 = makeTopic({ id: 't1', name: 'Algebra', subject: 'Math', difficulty: 3, confidence: 3 });
    const t2 = makeTopic({ id: 't2', name: 'Biology', subject: 'Math', difficulty: 3, confidence: 3 });
    const t3 = makeTopic({ id: 't3', name: 'Archived', subject: 'Math', archived: true });
    const t4 = makeTopic({ id: 't4', name: 'PastExam', subject: 'Math', examDate: '2026-03-01' });

    const preservedSessions: Session[] = [
      makeSession({
        id: 'ses_t1_learn_1',
        topicId: 't1',
        date: '2026-02-20',
        completed: true,
        completedAt: '2026-02-20T09:25:00.000Z',
        recall: 'nailed',
        actualMinutes: 25,
      }),
      makeSession({
        id: 'ses_t1_revisit_2',
        topicId: 't1',
        date: '2026-02-21',
        startMinute: 600,
        duration: 20,
        kind: 'revisit',
        pass: 2,
        completed: true,
        recall: 'shaky',
      }),
      makeSession({
        id: 'ses_t1_revisit_3',
        topicId: 't1',
        date: '2026-02-22',
        kind: 'revisit',
        pass: 3,
        completed: true,
        recall: 'nailed',
      }),
      makeSession({ id: 'ses_t2_learn_1', topicId: 't2', date: '2026-02-25', completed: true }),
      makeSession({ id: 'ses_t3_learn_1', topicId: 't3', date: '2026-02-20', completed: true }),
      makeSession({
        id: 'ses_t3_revisit_2',
        topicId: 't3',
        date: '2026-03-01',
        startMinute: 600,
        kind: 'revisit',
        pass: 2,
      }),
      makeSession({ id: 'ses_t4_learn_1', topicId: 't4', date: '2026-02-20', completed: true }),
    ];
    const staleSessions: Session[] = [
      // t2 has three stale sessions dated today or later; all must be discarded.
      makeSession({ id: 'ses_t2_revisit_2', topicId: 't2', date: '2026-03-06', startMinute: 900, kind: 'revisit', pass: 2 }),
      makeSession({ id: 'ses_t2_revisit_3', topicId: 't2', date: '2026-03-02', startMinute: 900, kind: 'revisit', pass: 3 }),
      makeSession({ id: 'ses_t2_revisit_4', topicId: 't2', date: '2026-03-09', startMinute: 900, kind: 'revisit', pass: 4 }),
      // Archived / past-exam / unknown topics: future incomplete sessions vanish with no regeneration.
      makeSession({ id: 'ses_t3_revisit_3', topicId: 't3', date: '2026-03-05', kind: 'revisit', pass: 3 }),
      makeSession({ id: 'ses_t4_revisit_2', topicId: 't4', date: '2026-03-04', startMinute: 700, kind: 'revisit', pass: 2 }),
      makeSession({ id: 'ses_ghost_learn_1', topicId: 'ghost', date: '2026-03-05' }),
    ];
    const result = generateSchedule({
      topics: [t1, t2, t3, t4],
      sessions: [...preservedSessions, ...staleSessions],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS, // 2 blocks/day, 25 minutes, starts 09:00
    });

    expect(result.map((s) => [s.id, s.date, s.startMinute, s.completed])).toEqual([
      ['ses_t1_learn_1', '2026-02-20', 540, true],
      ['ses_t3_learn_1', '2026-02-20', 540, true],
      ['ses_t4_learn_1', '2026-02-20', 540, true], // completed work is kept even for archived/past-exam topics
      ['ses_t1_revisit_2', '2026-02-21', 600, true],
      ['ses_t1_revisit_3', '2026-02-22', 540, true],
      ['ses_t2_learn_1', '2026-02-25', 540, true],
      ['ses_t3_revisit_2', '2026-03-01', 600, false],
      ['ses_t1_revisit_4', '2026-03-02', 540, false],
      ['ses_t2_revisit_2', '2026-03-02', 570, false],
      ['ses_t2_revisit_3', '2026-03-03', 540, false],
      ['ses_t2_revisit_4', '2026-03-04', 540, false],
    ]);

    // Preserved records are untouched (including their original fields).
    for (const original of preservedSessions) {
      expect(result.find((s) => s.id === original.id)).toEqual(original);
    }
    // No stale future/today copy survives; regenerated sessions use canonical ids/dates.
    expect(result.find((s) => s.id === 'ses_t2_revisit_2')).toEqual({
      id: 'ses_t2_revisit_2',
      topicId: 't2',
      date: '2026-03-02',
      startMinute: 570,
      duration: 25,
      kind: 'revisit',
      pass: 2,
      completed: false,
    });
    expect(result.find((s) => s.id === 'ses_t2_revisit_3')?.startMinute).toBe(540);
    expect(result.find((s) => s.id === 'ses_t2_revisit_3')?.date).toBe('2026-03-03');
    expect(result.some((s) => s.topicId === 'ghost')).toBe(false);
    expect(result.some((s) => s.topicId === 't4' && s.date > '2026-03-01')).toBe(false);
    expect(result.some((s) => s.topicId === 't3' && s.date > '2026-03-01')).toBe(false);
    // Newly generated sessions carry only the base fields.
    const planned = result.filter((s) => !s.completed && s.date >= '2026-03-02');
    for (const session of planned) {
      expect(Object.keys(session).sort()).toEqual(
        ['completed', 'date', 'duration', 'id', 'kind', 'pass', 'startMinute', 'topicId'].sort(),
      );
    }
  });

  it('counts a learn session completed today as the anchor and preserves it', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const doneToday = makeSession({
      id: 'ses_t1_learn_1',
      topicId: 't1',
      date: '2026-03-02',
      completed: true,
      completedAt: '2026-03-02T09:25:00.000Z',
      recall: 'shaky',
      actualMinutes: 22,
    });
    const result = generateSchedule({
      topics: [topic],
      sessions: [doneToday],
      checkIns: [],
      today: '2026-03-02',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result[0]).toEqual(doneToday);
    expect(result.slice(1).map((s) => [s.id, s.date, s.pass, s.completed])).toEqual([
      ['ses_t1_revisit_2', '2026-03-03', 2, false],
      ['ses_t1_revisit_3', '2026-03-04', 3, false],
      ['ses_t1_revisit_4', '2026-03-07', 4, false],
    ]);
  });

  it('preserves a completed session even when it is dated in the future', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 });
    const futureDone = makeSession({
      id: 'ses_t1_learn_1',
      topicId: 't1',
      date: '2026-03-10',
      completed: true,
      completedAt: '2026-03-02T10:00:00.000Z',
    });
    const result = generateSchedule({
      topics: [topic],
      sessions: [futureDone],
      checkIns: [],
      today: '2026-03-02',
      settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
    });
    expect(result[0]).toEqual(futureDone);
    expect(result.slice(1).map((s) => [s.pass, s.date])).toEqual([
      [2, '2026-03-11'],
      [3, '2026-03-12'],
      [4, '2026-03-15'],
    ]);
  });
});

describe('generateSchedule — preserved sessions consume daily capacity and slots', () => {
  it('starts regenerated sessions after a completed session today and respects capacity', () => {
    // medium: 100 min/day = 4 blocks of 25 minutes at 09:00, 09:30, 10:00, 10:30.
    const doneToday = makeSession({
      id: 'ses_t1_learn_1',
      topicId: 't1',
      date: '2026-03-02',
      startMinute: 540,
      completed: true,
      completedAt: '2026-03-02T09:25:00.000Z',
    });
    const topics = [
      makeTopic({ id: 't1', name: 'Algebra' }),
      makeTopic({ id: 't2', name: 'Biology' }),
      makeTopic({ id: 't3', name: 'Chemistry' }),
      makeTopic({ id: 't4', name: 'Drama' }),
      makeTopic({ id: 't5', name: 'Economics' }),
    ];
    const settings: ScheduleSettings = { dailyMinutes: 100, startTime: '09:00', studyDays: [] };
    const result = generateSchedule({
      topics,
      sessions: [doneToday],
      checkIns: [],
      today: '2026-03-02',
      settings,
    });

    // The preserved record is returned untouched.
    expect(result.find((s) => s.id === 'ses_t1_learn_1')).toEqual(doneToday);

    const today = result.filter((s) => s.date === '2026-03-02');
    expect(today.map((s) => [s.topicId, s.startMinute, s.completed])).toEqual([
      ['t1', 540, true],
      ['t2', 570, false],
      ['t3', 600, false],
      ['t4', 630, false],
    ]);

    // Regenerated sessions today flow after the preserved 09:00-09:25 block.
    const regeneratedToday = today.filter((s) => !s.completed);
    for (const s of regeneratedToday) {
      expect(s.startMinute).toBeGreaterThanOrEqual(570); // 09:30
    }
    // No two sessions on the same day share a start time.
    expect(new Set(today.map((s) => s.startMinute)).size).toBe(today.length);
    // Preserved work counts toward the daily capacity: today never exceeds it,
    // so one of today's candidates (t5) loses its slot and spills forward.
    const capacity = getBlockCount(settings.dailyMinutes, 'medium');
    expect(capacity).toBe(4);
    expect(today.length).toBeLessThanOrEqual(capacity);
    expect(today.some((s) => s.topicId === 't5')).toBe(false);
    // t5 loses its slot today; tomorrow t1's first revisit takes the 09:00
    // slot and t5's learn flows into the second one at 09:30.
    const spilled = result.find((s) => s.topicId === 't5');
    expect(spilled).toBeDefined();
    expect(spilled!.topicId).toBe('t5');
    expect(spilled!.kind).toBe('learn');
    expect([spilled!.date, spilled!.startMinute]).toEqual(['2026-03-03', 570]);

    // Every day stays within capacity and away from duplicate start times.
    const byDate = new Map<string, number[]>();
    for (const s of result) {
      byDate.set(s.date, [...(byDate.get(s.date) ?? []), s.startMinute]);
    }
    for (const starts of byDate.values()) {
      expect(starts.length).toBeLessThanOrEqual(capacity);
      expect(new Set(starts).size).toBe(starts.length);
    }
  });

  it('places no new sessions today when preserved sessions already fill or exceed capacity', () => {
    // Today's exam means these completed learns produce no future revisits.
    const done = [
      makeSession({
        id: 'ses_t1_learn_1',
        topicId: 't1',
        date: '2026-03-02',
        startMinute: 540,
        completed: true,
        completedAt: '2026-03-02T09:25:00.000Z',
      }),
      makeSession({
        id: 'ses_t2_learn_1',
        topicId: 't2',
        date: '2026-03-02',
        startMinute: 570,
        completed: true,
        completedAt: '2026-03-02T09:55:00.000Z',
      }),
      makeSession({
        id: 'ses_t3_learn_1',
        topicId: 't3',
        date: '2026-03-02',
        startMinute: 600,
        completed: true,
        completedAt: '2026-03-02T10:25:00.000Z',
      }),
    ];
    const result = generateSchedule({
      topics: [
        makeTopic({ id: 't1', name: 'Algebra', examDate: '2026-03-02' }),
        makeTopic({ id: 't2', name: 'Biology', examDate: '2026-03-02' }),
        makeTopic({ id: 't3', name: 'Chemistry', examDate: '2026-03-02' }),
        makeTopic({ id: 't4', name: 'Drama' }),
      ],
      sessions: done,
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 50, startTime: '09:00', studyDays: [] }, // 2 blocks/day
    });
    // 3 preserved sessions > 2-block capacity: remaining capacity clamps to 0.
    expect(result.filter((s) => s.date === '2026-03-02')).toEqual(done);
    // The only remaining candidate spills to tomorrow at the first slot.
    expect(result.filter((s) => !s.completed).map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['t4', '2026-03-03', 540],
    ]);
  });

  it('flows regenerated sessions after a completed future session on that date', () => {
    const futureDone = makeSession({
      id: 'ses_z_learn_1',
      topicId: 'z',
      date: '2026-03-05',
      startMinute: 540,
      completed: true,
      completedAt: '2026-03-02T10:00:00.000Z',
    });
    const learners = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((name) =>
      makeTopic({ id: name.toLowerCase(), name }),
    );
    const result = generateSchedule({
      topics: [...learners, makeTopic({ id: 'z', name: 'Z', examDate: '2026-03-05' })],
      sessions: [futureDone],
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 50, startTime: '09:00', studyDays: [] }, // 2 blocks/day
    });
    expect(result.find((s) => s.id === 'ses_z_learn_1')).toEqual(futureDone);
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['a', '2026-03-02', 540],
      ['b', '2026-03-02', 570],
      ['c', '2026-03-03', 540],
      ['d', '2026-03-03', 570],
      ['e', '2026-03-04', 540],
      ['f', '2026-03-04', 570],
      ['z', '2026-03-05', 540], // preserved completed block
      ['g', '2026-03-05', 570], // regenerated block flows after it
      ['h', '2026-03-06', 540], // capacity (2) reached on 03-05
    ]);
  });
});

describe('getStudyStats', () => {
  it('returns zeros and a null recall rate for no sessions', () => {
    expect(getStudyStats([], '2026-03-02')).toEqual({
      sessionsCompleted: 0,
      totalMinutes: 0,
      recallRate: null,
      nailed: 0,
      shaky: 0,
      again: 0,
      activeDays: 0,
    });
  });

  it('aggregates completed sessions only, preferring actualMinutes when present', () => {
    const sessions: Session[] = [
      makeSession({ id: 's1', topicId: 't1', date: '2026-03-01', duration: 25, actualMinutes: 30, completed: true, recall: 'nailed' }),
      makeSession({ id: 's2', topicId: 't2', date: '2026-03-01', duration: 15, completed: true, recall: 'nailed' }),
      makeSession({ id: 's3', topicId: 't1', date: '2026-03-02', duration: 25, actualMinutes: 20, completed: true, recall: 'shaky' }),
      makeSession({ id: 's4', topicId: 't3', date: '2026-03-02', duration: 35, completed: true, recall: 'again' }),
      makeSession({ id: 's5', topicId: 't2', date: '2026-03-03', duration: 25, completed: false, recall: 'nailed' }),
      makeSession({ id: 's6', topicId: 't4', date: '2026-03-03', duration: 25, completed: true }),
    ];
    // Completed minutes: 30 + 15 + 20 + 35 + 25 = 125; active days: 03-01, 03-02, 03-03.
    expect(getStudyStats(sessions, '2026-03-02')).toEqual({
      sessionsCompleted: 5,
      totalMinutes: 125,
      recallRate: 50, // 2 nailed of 4 recall entries
      nailed: 2,
      shaky: 1,
      again: 1,
      activeDays: 3,
    });
  });

  it('has a null recall rate when completed sessions carry no recall entries', () => {
    const sessions: Session[] = [
      makeSession({ id: 's1', topicId: 't1', date: '2026-03-01', completed: true }),
      makeSession({ id: 's2', topicId: 't1', date: '2026-03-02', completed: true, actualMinutes: 0 }),
    ];
    expect(getStudyStats(sessions)).toEqual({
      sessionsCompleted: 2,
      totalMinutes: 25,
      recallRate: null,
      nailed: 0,
      shaky: 0,
      again: 0,
      activeDays: 2,
    });
  });

  it('rounds the recall rate to the nearest whole percent', () => {
    const rate = (nailed: number, shaky: number, again: number) => {
      const sessions: Session[] = [];
      for (let i = 0; i < nailed; i += 1) {
        sessions.push(makeSession({ id: `n${i}`, topicId: 't', date: '2026-03-01', completed: true, recall: 'nailed' }));
      }
      for (let i = 0; i < shaky; i += 1) {
        sessions.push(makeSession({ id: `s${i}`, topicId: 't', date: '2026-03-02', completed: true, recall: 'shaky' }));
      }
      for (let i = 0; i < again; i += 1) {
        sessions.push(makeSession({ id: `a${i}`, topicId: 't', date: '2026-03-03', completed: true, recall: 'again' }));
      }
      return getStudyStats(sessions).recallRate;
    };
    expect(rate(2, 1, 0)).toBe(67);
    expect(rate(1, 2, 0)).toBe(33);
    expect(rate(1, 0, 2)).toBe(33);
    expect(rate(2, 0, 1)).toBe(67);
    expect(rate(1, 1, 1)).toBe(33);
    expect(rate(3, 1, 0)).toBe(75);
    expect(rate(0, 3, 1)).toBe(0);
    expect(rate(4, 0, 0)).toBe(100);
  });

  it('returns the same stats regardless of the ignored today argument', () => {
    const sessions: Session[] = [
      makeSession({ id: 's1', topicId: 't1', date: '2026-03-01', completed: true, recall: 'nailed' }),
    ];
    expect(getStudyStats(sessions, '2030-01-01')).toEqual(getStudyStats(sessions, '2026-03-02'));
    expect(getStudyStats(sessions)).toEqual(getStudyStats(sessions, '2026-03-02'));
  });
});

describe('getSubjectProgress', () => {
  it('summarises active topics per subject and ignores archived or unknown-topic sessions', () => {
    const topics: Topic[] = [
      makeTopic({ id: 'm1', subject: 'Math', confidence: 3 }),
      makeTopic({ id: 'm2', subject: 'Math', confidence: 4 }),
      makeTopic({ id: 'm3', subject: 'Math', confidence: 5 }),
      makeTopic({ id: 'p1', subject: 'Physics', confidence: 4 }),
      makeTopic({ id: 'p2', subject: 'Physics', confidence: 5 }),
      makeTopic({ id: 'c1', subject: 'Chemistry', confidence: 2 }),
      makeTopic({ id: 'c2', subject: 'Chemistry', confidence: 3 }),
      makeTopic({ id: 'c3', subject: 'Chemistry', confidence: 3 }),
      makeTopic({ id: 'b1', subject: 'Biology', confidence: 4 }),
      makeTopic({ id: 'mx', subject: 'Math', confidence: 1, archived: true }),
    ];
    const sessions: Session[] = [
      // Math m1: four revisits (three completed, one pending) plus a completed learn.
      makeSession({ id: 'ses_m1_revisit_2', topicId: 'm1', date: '2026-03-01', kind: 'revisit', pass: 2, completed: true }),
      makeSession({ id: 'ses_m1_revisit_3', topicId: 'm1', date: '2026-03-02', kind: 'revisit', pass: 3, completed: true }),
      makeSession({ id: 'ses_m1_revisit_4', topicId: 'm1', date: '2026-03-05', kind: 'revisit', pass: 4, completed: false }),
      makeSession({ id: 'ses_repair_x', topicId: 'm1', date: '2026-03-03', kind: 'revisit', pass: 0, completed: true, repairFor: 'x' }),
      makeSession({ id: 'ses_m1_learn_1', topicId: 'm1', date: '2026-02-28', kind: 'learn', pass: 1, completed: true }),
      // Math m2: one pending revisit; learn session does not count as planned.
      makeSession({ id: 'ses_m2_revisit_2', topicId: 'm2', date: '2026-03-04', kind: 'revisit', pass: 2, completed: false }),
      makeSession({ id: 'ses_m2_learn_1', topicId: 'm2', date: '2026-03-01', kind: 'learn', pass: 1, completed: true }),
      // Physics p1: one completed and one pending revisit.
      makeSession({ id: 'ses_p1_revisit_2', topicId: 'p1', date: '2026-03-01', kind: 'revisit', pass: 2, completed: true }),
      makeSession({ id: 'ses_p1_revisit_3', topicId: 'p1', date: '2026-03-04', kind: 'revisit', pass: 3, completed: false }),
      // Chemistry c1: only a learn session.
      makeSession({ id: 'ses_c1_learn_1', topicId: 'c1', date: '2026-03-01', kind: 'learn', pass: 1, completed: true }),
      // Archived topic and unknown topic sessions are ignored.
      makeSession({ id: 'ses_mx_revisit_2', topicId: 'mx', date: '2026-03-01', kind: 'revisit', pass: 2, completed: true }),
      makeSession({ id: 'ses_nobody_revisit_2', topicId: 'nobody', date: '2026-03-01', kind: 'revisit', pass: 2, completed: true }),
    ];
    const checkIns: CheckIn[] = [makeCheckIn({ id: 'x', topicId: 'm1', date: '2026-03-02' })];

    expect(getSubjectProgress(topics, sessions, checkIns)).toEqual([
      { subject: 'Biology', topics: 1, completed: 0, planned: 0, avgConfidence: 4 },
      { subject: 'Chemistry', topics: 3, completed: 0, planned: 0, avgConfidence: 2.7 }, // 8/3 = 2.666... -> 2.7
      { subject: 'Math', topics: 3, completed: 3, planned: 5, avgConfidence: 4 },
      { subject: 'Physics', topics: 2, completed: 1, planned: 2, avgConfidence: 4.5 },
    ]);
  });

  it('returns an empty list when there are no active topics', () => {
    expect(getSubjectProgress([], [], [])).toEqual([]);
    expect(
      getSubjectProgress([makeTopic({ id: 'a', subject: 'Math', archived: true })], [], []),
    ).toEqual([]);
  });

  it('reports avgConfidence rounded to one decimal place', () => {
    const topics = [
      makeTopic({ id: 'a', subject: 'History', confidence: 1 }),
      makeTopic({ id: 'b', subject: 'History', confidence: 2 }),
      makeTopic({ id: 'c', subject: 'History', confidence: 2 }),
    ];
    const [row] = getSubjectProgress(topics, [], []);
    expect(row.avgConfidence).toBe(1.7); // 5/3 = 1.666...
    expect(getSubjectProgress(topics, [], [])[0]).toEqual({
      subject: 'History',
      topics: 3,
      completed: 0,
      planned: 0,
      avgConfidence: 1.7,
    });
  });

  it('does not mutate the topics or sessions passed in', () => {
    const topics = [makeTopic({ id: 'a', subject: 'Math', confidence: 3 })];
    const sessions = [
      makeSession({ id: 'r', topicId: 'a', date: '2026-03-01', kind: 'revisit', pass: 2, completed: true }),
    ];
    const topicsCopy = JSON.parse(JSON.stringify(topics));
    const sessionsCopy = JSON.parse(JSON.stringify(sessions));
    getSubjectProgress(topics, sessions, []);
    expect(topics).toEqual(topicsCopy);
    expect(sessions).toEqual(sessionsCopy);
  });
});

describe('getNextExam', () => {
  it('returns null when there are no active upcoming exams', () => {
    expect(getNextExam([], '2026-03-02')).toBeNull();
    expect(getNextExam([makeTopic({ id: 'past', examDate: '2026-03-01' })], '2026-03-02')).toBeNull();
    expect(
      getNextExam([makeTopic({ id: 'arch', examDate: '2026-03-02', archived: true })], '2026-03-02'),
    ).toBeNull();
  });

  it('picks the nearest active exam dated today or later', () => {
    const topics = [
      makeTopic({ id: 'late', examDate: '2026-03-20' }),
      makeTopic({ id: 'soon', examDate: '2026-03-03' }),
      makeTopic({ id: 'today', examDate: '2026-03-02' }),
      makeTopic({ id: 'past', examDate: '2026-03-01' }),
    ];
    expect(getNextExam(topics, '2026-03-02')?.id).toBe('today');
    expect(getNextExam(topics.slice(0, 2), '2026-03-02')?.id).toBe('soon');
  });

  it('breaks ties by lower confidence, then name, then id', () => {
    const topics = [
      makeTopic({ id: 'high', name: 'Alpha', examDate: '2026-03-05', confidence: 5 }),
      makeTopic({ id: 'tieB', name: 'Beta', examDate: '2026-03-05', confidence: 2 }),
      makeTopic({ id: 'tieA', name: 'Alpha', examDate: '2026-03-05', confidence: 2 }),
      makeTopic({ id: 'z9', name: 'Same', examDate: '2026-03-05', confidence: 2 }),
      makeTopic({ id: 'a9', name: 'Same', examDate: '2026-03-05', confidence: 2 }),
    ];
    // Same date and confidence -> name 'Alpha' wins.
    expect(getNextExam(topics, '2026-03-02')?.id).toBe('tieA');
    // Without Alpha, name 'Beta' beats 'Same'.
    expect(getNextExam(topics.filter((t) => t.id !== 'tieA'), '2026-03-02')?.id).toBe('tieB');
    // Same date/confidence/name -> lower topic id wins.
    expect(
      getNextExam([topics[0], topics[3], topics[4]], '2026-03-02')?.id,
    ).toBe('a9');
    expect(
      getNextExam([topics[0], topics[3]], '2026-03-02')?.id,
    ).toBe('z9');
    // Lower confidence beats name.
    expect(getNextExam([topics[0], topics[1]], '2026-03-02')?.id).toBe('tieB');
  });

  it('does not modify the input array and returns the original topic object', () => {
    const topics = [
      makeTopic({ id: 'late', examDate: '2026-03-20' }),
      makeTopic({ id: 'soon', examDate: '2026-03-03' }),
    ];
    const copy = [...topics];
    const next = getNextExam(topics, '2026-03-02');
    expect(next).toBe(topics[1]);
    expect(topics).toEqual(copy);
  });
});

describe('updateConfidenceAfterRecall', () => {
  it('raises confidence by 1 on nailed, clamped at 5', () => {
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 1 }), 'nailed').confidence).toBe(2);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 3 }), 'nailed').confidence).toBe(4);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 4 }), 'nailed').confidence).toBe(5);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 5 }), 'nailed').confidence).toBe(5);
  });

  it('lowers confidence by 1 on shaky, clamped at 1', () => {
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 5 }), 'shaky').confidence).toBe(4);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 3 }), 'shaky').confidence).toBe(2);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 2 }), 'shaky').confidence).toBe(1);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 1 }), 'shaky').confidence).toBe(1);
  });

  it('lowers confidence by 2 on again, clamped at 1', () => {
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 5 }), 'again').confidence).toBe(3);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 4 }), 'again').confidence).toBe(2);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 3 }), 'again').confidence).toBe(1);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 2 }), 'again').confidence).toBe(1);
    expect(updateConfidenceAfterRecall(makeTopic({ id: 't', confidence: 1 }), 'again').confidence).toBe(1);
  });

  it('returns a new topic object, leaves the original untouched and preserves other fields', () => {
    const original = makeTopic({
      id: 't1',
      name: 'Organic Chemistry',
      subject: 'Chemistry',
      examDate: '2026-06-15',
      difficulty: 4,
      confidence: 3,
      createdAt: '2026-01-05T08:00:00.000Z',
    });
    const snapshot = { ...original };

    const updated = updateConfidenceAfterRecall(original, 'shaky');
    expect(updated).not.toBe(original);
    expect(updated).toEqual({ ...original, confidence: 2 });
    expect(original).toEqual(snapshot);
    expect(original.confidence).toBe(3);

    const again = updateConfidenceAfterRecall(original, 'again');
    expect(again).toEqual({ ...original, confidence: 1 });
    expect(original.confidence).toBe(3);
  });
});

describe('DEFAULT_HORIZON_DAYS', () => {
  it('exports 14 and applies today..today+14 inclusively when horizonDays is omitted', () => {
    expect(DEFAULT_HORIZON_DAYS).toBe(14);
    const topic = makeTopic({ id: 't1', difficulty: 5, confidence: 1 }); // gaps [3, 7, 14]
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-02', completed: true });
    const run = (horizonDays?: number) =>
      generateSchedule({
        topics: [topic],
        sessions: [learn],
        checkIns: [],
        today: '2026-03-02',
        ...(horizonDays === undefined ? {} : { horizonDays }),
        settings: { ...BASE_SETTINGS, dailyMinutes: 200 },
      })
        .filter((s) => !s.completed)
        .map((s) => [s.pass, s.date]);

    const expected = [
      [2, '2026-03-05'],
      [3, '2026-03-09'],
      [4, '2026-03-16'], // today + 14, included by the default horizon
    ];
    expect(run()).toEqual(expected);
    expect(run(DEFAULT_HORIZON_DAYS)).toEqual(expected);
    expect(run(13)).toEqual([
      [2, '2026-03-05'],
      [3, '2026-03-09'], // pass 4 on today+14 is beyond horizonEnd 03-15
    ]);
  });
});

describe('generateSchedule — unique session ids', () => {
  it('preserves a missed past session untouched and gives the regenerated learn a unique deterministic id', () => {
    const topic = makeTopic({ id: 't1', name: 'Algebra', subject: 'Math' });
    const missed = makeSession({
      id: 'ses_t1_learn_1',
      topicId: 't1',
      date: '2026-02-25',
      startMinute: 600,
      duration: 20,
      started: true,
    });
    const input = {
      topics: [topic],
      sessions: [missed],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    };
    const result = generateSchedule(input);

    expect(result[0]).toBe(missed); // preserved record is the exact original object
    expect(result[0]).toEqual({
      id: 'ses_t1_learn_1',
      topicId: 't1',
      date: '2026-02-25',
      startMinute: 600,
      duration: 20,
      kind: 'learn',
      pass: 1,
      completed: false,
      started: true,
    });
    expect(result).toEqual([missed, {
      id: 'ses_t1_learn_1_20260302',
      topicId: 't1',
      date: '2026-03-02',
      startMinute: 540,
      duration: 25,
      kind: 'learn',
      pass: 1,
      completed: false,
    }]);
    expect(result.map((s) => s.id)).toEqual(['ses_t1_learn_1', 'ses_t1_learn_1_20260302']);
    expect(new Set(result.map((s) => s.id)).size).toBe(result.length);
    // Replanning with the same inputs is deterministic and idempotent.
    expect(generateSchedule(input)).toEqual(result);
    expect(generateSchedule({ ...input, sessions: result })).toEqual(result);
  });

  it('falls back to _2, _3 suffixes when the day-stamped id is also taken', () => {
    const topic = makeTopic({ id: 't1' });
    const missed1 = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-23' });
    const missed2 = makeSession({ id: 'ses_t1_learn_1_20260302', topicId: 't1', date: '2026-02-24' });
    const missed3 = makeSession({ id: 'ses_t1_learn_1_20260302_2', topicId: 't1', date: '2026-02-25' });
    const result = generateSchedule({
      topics: [topic],
      sessions: [missed1, missed2, missed3],
      checkIns: [],
      today: '2026-03-02',
      settings: BASE_SETTINGS,
    });
    expect(result).toEqual([
      missed1,
      missed2,
      missed3,
      {
        id: 'ses_t1_learn_1_20260302_3',
        topicId: 't1',
        date: '2026-03-02',
        startMinute: 540,
        duration: 25,
        kind: 'learn',
        pass: 1,
        completed: false,
      },
    ]);
    expect(new Set(result.map((s) => s.id)).size).toBe(4);
  });

  it('stamps a revisit whose canonical id is held by a preserved past incomplete revisit', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 }); // gaps [1, 2, 5]
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-02-20', completed: true });
    const missedVisit = makeSession({
      id: 'ses_t1_revisit_2',
      topicId: 't1',
      date: '2026-02-23',
      kind: 'revisit',
      pass: 2,
    });
    const result = generateSchedule({
      topics: [topic],
      sessions: [learn, missedVisit],
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] }, // 4 blocks/day
    });
    // The missed incomplete revisit does not count as completed, so passes 2-4
    // are still due; pass 2's canonical id is taken and gets the day stamp.
    expect(result.map((s) => [s.id, s.date, s.pass])).toEqual([
      ['ses_t1_learn_1', '2026-02-20', 1],
      ['ses_t1_revisit_2', '2026-02-23', 2],
      ['ses_t1_revisit_2_20260302', '2026-03-02', 2],
      ['ses_t1_revisit_3', '2026-03-03', 3],
      ['ses_t1_revisit_4', '2026-03-04', 4],
    ]);
    expect(result[0]).toBe(learn);
    expect(result[1]).toBe(missedVisit);
    expect(new Set(result.map((s) => s.id)).size).toBe(result.length);
  });

  it('stamps a repair id when a preserved record already uses the base id without linking the check-in', () => {
    const topic = makeTopic({ id: 't1' });
    const orphan = makeSession({
      id: 'ses_repair_c1',
      topicId: 't1',
      date: '2026-03-01',
      startMinute: 700,
      kind: 'revisit',
      pass: 0,
    });
    const result = generateSchedule({
      topics: [topic],
      sessions: [orphan],
      checkIns: [makeCheckIn({ id: 'c1', topicId: 't1', date: '2026-03-02', recall: 'again' })],
      today: '2026-03-02',
      settings: { dailyMinutes: 100, startTime: '09:00', studyDays: [] },
    });
    expect(result[0]).toBe(orphan);
    expect(result.map((s) => [s.id, s.date, s.pass])).toEqual([
      ['ses_repair_c1', '2026-03-01', 0],
      ['ses_t1_learn_1', '2026-03-02', 1],
      ['ses_repair_c1_20260302', '2026-03-03', 0],
    ]);
    expect(result[2].repairFor).toBe('c1');
    expect(result[2].kind).toBe('revisit');
    expect(new Set(result.map((s) => s.id)).size).toBe(result.length);
  });

  it('produces schedules that pass validateAppState and parseAppStateJson despite collisions and midnight limits', () => {
    const settings: Settings = {
      name: 'Reva',
      examLabel: 'Finals',
      dailyMinutes: 240,
      startTime: '23:00',
      studyDays: [0, 1, 2, 3, 4, 5, 6],
    };
    const topics = [
      makeTopic({ id: 't1', name: 'Algebra', subject: 'Math', difficulty: 3, confidence: 3 }),
      makeTopic({ id: 't2', name: 'Zoology', subject: 'Biology', difficulty: 5, confidence: 1 }),
    ];
    const missed = makeSession({
      id: 'ses_t1_learn_1',
      topicId: 't1',
      date: '2026-02-25',
      startMinute: 600,
      duration: 20,
      started: true,
    });
    const orphanRepair = makeSession({
      id: 'ses_repair_c9',
      topicId: 't2',
      date: '2026-02-26',
      kind: 'revisit',
      pass: 0,
    });
    const checkIns: CheckIn[] = [
      makeCheckIn({ id: 'c9', topicId: 't2', date: '2026-02-25', recall: 'again', minutes: 20 }), // due 02-26 -> today
      makeCheckIn({ id: 'c1', topicId: 't1', date: '2026-03-02', recall: 'shaky' }), // due 03-04
    ];
    const input = {
      topics,
      sessions: [missed, orphanRepair],
      checkIns,
      today: '2026-03-02',
      energy: 'deep' as const,
      settings,
    };
    const sessions = generateSchedule(input);

    // deep + 240 min requests 8 blocks of 35 min from 23:00, but only the first
    // (1380..1415) fits before midnight; every other session spills a day later.
    expect(sessions.map((s) => [s.id, s.topicId, s.date, s.startMinute, s.duration, s.kind, s.pass, s.repairFor])).toEqual([
      ['ses_t1_learn_1', 't1', '2026-02-25', 600, 20, 'learn', 1, undefined],
      ['ses_repair_c9', 't2', '2026-02-26', 540, 25, 'revisit', 0, undefined],
      ['ses_repair_c9_20260302', 't2', '2026-03-02', 1380, 35, 'revisit', 0, 'c9'],
      ['ses_t2_learn_1', 't2', '2026-03-03', 1380, 35, 'learn', 1, undefined],
      ['ses_repair_c1', 't1', '2026-03-04', 1380, 35, 'revisit', 0, 'c1'],
      ['ses_t1_learn_1_20260302', 't1', '2026-03-05', 1380, 35, 'learn', 1, undefined],
    ]);
    expect(sessions[0]).toBe(missed);
    expect(sessions[1]).toBe(orphanRepair);
    expect(new Set(sessions.map((s) => s.id)).size).toBe(sessions.length);
    for (const s of sessions) {
      expect(s.startMinute).toBeLessThanOrEqual(1439);
      expect(s.startMinute + s.duration).toBeLessThanOrEqual(1440);
    }

    const state: AppState = { version: 1, topics, sessions, checkIns, settings };
    expect(validateAppState(state)).toEqual({ ok: true, state });
    expect(parseAppStateJson(JSON.stringify(state))).toEqual({ ok: true, state });
    // Same inputs replan to identical output (unique ids are stable).
    expect(generateSchedule(input)).toEqual(sessions);
    expect(generateSchedule({ ...input, sessions })).toEqual(sessions);
  });
});

describe('generateSchedule — midnight-safe block placement', () => {
  const LATE_DEEP: ScheduleSettings = { dailyMinutes: 240, startTime: '23:00', studyDays: [] };
  const names = ['A', 'B', 'C', 'D', 'E'];
  const fiveTopics = names.map((name) => makeTopic({ id: name.toLowerCase(), name }));

  it('places only blocks that finish by midnight and spills the rest to following days', () => {
    const result = generateSchedule({
      topics: fiveTopics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'deep',
      settings: LATE_DEEP, // 8 blocks requested; 23:00 + 35m = 1415 fits, the next would end 1455
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute, s.duration])).toEqual([
      ['a', '2026-03-02', 1380, 35],
      ['b', '2026-03-03', 1380, 35],
      ['c', '2026-03-04', 1380, 35],
      ['d', '2026-03-05', 1380, 35],
      ['e', '2026-03-06', 1380, 35],
    ]);
    for (const s of result) {
      expect(s.startMinute).toBeGreaterThanOrEqual(0);
      expect(s.startMinute).toBeLessThanOrEqual(1439);
      expect(s.startMinute + s.duration).toBeLessThanOrEqual(1440);
    }
  });

  it('fills all blocks that fit and defers the overflow to the next day', () => {
    const result = generateSchedule({
      topics: fiveTopics,
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'deep',
      settings: { dailyMinutes: 240, startTime: '22:00', studyDays: [] },
      // starts: 1320..1355, 1360..1395, 1400..1435 fit; 1440..1475 crosses midnight.
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['a', '2026-03-02', 1320],
      ['b', '2026-03-02', 1360],
      ['c', '2026-03-02', 1400],
      ['d', '2026-03-03', 1320],
      ['e', '2026-03-03', 1360],
    ]);
    for (const s of result) {
      expect(s.startMinute + s.duration).toBeLessThanOrEqual(1440);
      expect(s.startMinute).toBeLessThanOrEqual(1439);
    }
  });

  it('allows a block that ends exactly at midnight, but not one minute more', () => {
    // deep: 35 min blocks, 40 min starts. 23:25 = 1405 -> 1405 + 35 = 1440 exactly.
    const exactDeep = generateSchedule({
      topics: fiveTopics.slice(0, 2),
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'deep',
      settings: { dailyMinutes: 240, startTime: '23:25', studyDays: [] },
    });
    expect(exactDeep.map((s) => [s.topicId, s.date, s.startMinute, s.duration])).toEqual([
      ['a', '2026-03-02', 1405, 35],
      ['b', '2026-03-03', 1405, 35],
    ]);

    // light: 15 min blocks, 20 min starts. 23:45 = 1425 -> 1425 + 15 = 1440 exactly.
    const exactLight = generateSchedule({
      topics: fiveTopics.slice(0, 2),
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      energy: 'light',
      settings: { dailyMinutes: 240, startTime: '23:45', studyDays: [] },
    });
    expect(exactLight.map((s) => [s.topicId, s.date, s.startMinute, s.duration])).toEqual([
      ['a', '2026-03-02', 1425, 15],
      ['b', '2026-03-03', 1425, 15],
    ]);
  });

  it('applies midnight protection to overdue revisits and repairs without changing their priority', () => {
    const topic = makeTopic({ id: 't1', difficulty: 3, confidence: 3 }); // gaps [1, 2, 5]
    const learn = makeSession({ id: 'ses_t1_learn_1', topicId: 't1', date: '2026-03-01', completed: true });
    const result = generateSchedule({
      topics: [topic],
      sessions: [learn],
      checkIns: [makeCheckIn({ id: 'c1', topicId: 't1', date: '2026-03-02', recall: 'again' })], // due 03-03
      today: '2026-03-02',
      energy: 'deep',
      settings: { dailyMinutes: 240, startTime: '23:25', studyDays: [] }, // one 35-min block (1405..1440) per day
    });
    // 03-02: pass 2 is due (03-02). 03-03: repair (tier 0) takes the only
    // slot, so pass 3 (due 03-03) spills to 03-04; pass 4 stays on 03-06.
    expect(result.map((s) => [s.id, s.date, s.startMinute, s.duration, s.pass])).toEqual([
      ['ses_t1_learn_1', '2026-03-01', 540, 25, 1],
      ['ses_t1_revisit_2', '2026-03-02', 1405, 35, 2],
      ['ses_repair_c1', '2026-03-03', 1405, 35, 0],
      ['ses_t1_revisit_3', '2026-03-04', 1405, 35, 3],
      ['ses_t1_revisit_4', '2026-03-06', 1405, 35, 4],
    ]);
    for (const s of result.filter((x) => !x.completed)) {
      expect(s.startMinute).toBeLessThanOrEqual(1439);
      expect(s.startMinute + s.duration).toBeLessThanOrEqual(1440);
    }
  });

  it('drops overflow that cannot spill within the horizon', () => {
    const result = generateSchedule({
      topics: fiveTopics.slice(0, 3),
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      horizonDays: 1, // only 03-02 and 03-03
      energy: 'deep',
      settings: LATE_DEEP,
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['a', '2026-03-02', 1380],
      ['b', '2026-03-03', 1380],
    ]);
    expect(result.some((s) => s.topicId === 'c')).toBe(false);
  });

  it('never places a block when even the first slot would cross midnight', () => {
    // 23:50 = 1430; medium blocks last 25 min -> 1455 > 1440, so nothing fits on any day.
    const result = generateSchedule({
      topics: fiveTopics.slice(0, 2),
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 240, startTime: '23:50', studyDays: [] },
    });
    expect(result).toEqual([]);
  });

  it('keeps normal-hours placements unchanged', () => {
    const result = generateSchedule({
      topics: fiveTopics.slice(0, 3),
      sessions: [],
      checkIns: [],
      today: '2026-03-02',
      settings: { dailyMinutes: 50, startTime: '09:00', studyDays: [] },
    });
    expect(result.map((s) => [s.topicId, s.date, s.startMinute])).toEqual([
      ['a', '2026-03-02', 540],
      ['b', '2026-03-02', 570],
      ['c', '2026-03-03', 540],
    ]);
  });
});
