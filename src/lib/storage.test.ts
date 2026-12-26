import { describe, expect, it, vi } from 'vitest';
import type { AppState } from '../types';
import {
  clearState,
  loadState,
  parseImportedState,
  saveState,
  serializeState,
  STORAGE_KEY,
} from './storage';
import {
  isValidDateString,
  isValidTimeString,
  parseAppState,
  parseAppStateJson,
  validateAppState,
} from './validation';

function makeState(): AppState {
  return {
    version: 1,
    topics: [
      {
        id: 'topic_os_deadlock',
        name: 'Deadlock & scheduling',
        subject: 'Operating Systems',
        examDate: '2026-04-10',
        difficulty: 5,
        confidence: 2,
        createdAt: '2026-03-01T08:00:00.000Z',
        archived: false,
      },
      {
        id: 'topic_dsa_graphs',
        name: 'Graphs: shortest paths',
        subject: 'DSA',
        examDate: '2026-04-17',
        difficulty: 5,
        confidence: 1,
        createdAt: '2026-03-01T08:00:00.000Z',
      },
    ],
    sessions: [
      {
        id: 'sess_1',
        topicId: 'topic_os_deadlock',
        date: '2026-03-02',
        startMinute: 540,
        duration: 45,
        kind: 'revisit',
        pass: 2,
        completed: true,
        completedAt: '2026-03-02T09:50:00.000Z',
        recall: 'shaky',
        actualMinutes: 42,
        started: true,
      },
      {
        id: 'sess_2',
        topicId: 'topic_dsa_graphs',
        date: '2026-03-03',
        startMinute: 585,
        duration: 45,
        kind: 'learn',
        pass: 1,
        completed: false,
        repairFor: 'sess_1',
      },
    ],
    checkIns: [
      {
        id: 'check_1',
        topicId: 'topic_os_deadlock',
        date: '2026-03-02',
        recall: 'again',
        minutes: 10,
      },
    ],
    settings: {
      name: 'Revant',
      examLabel: 'End-semester exams',
      dailyMinutes: 90,
      startTime: '09:00',
      studyDays: [1, 2, 3, 4, 5, 6],
    },
  };
}

function firstError(raw: string): string {
  const result = parseAppStateJson(raw);
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('expected failure');
  return result.errors[0];
}

describe('date and time validators', () => {
  it('accepts real calendar dates and rejects impossible ones', () => {
    expect(isValidDateString('2026-03-01')).toBe(true);
    expect(isValidDateString('2024-02-29')).toBe(true);
    expect(isValidDateString('2026-02-30')).toBe(false);
    expect(isValidDateString('2025-02-29')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('2026-00-10')).toBe(false);
    expect(isValidDateString('2026-04-31')).toBe(false);
    expect(isValidDateString('2026-3-1')).toBe(false);
    expect(isValidDateString('2026-03-01T00:00:00Z')).toBe(false);
    expect(isValidDateString(20260301)).toBe(false);
    expect(isValidDateString(null)).toBe(false);
  });

  it('handles century leap-year rules', () => {
    expect(isValidDateString('2000-02-29')).toBe(true);
    expect(isValidDateString('1900-02-29')).toBe(false);
    expect(isValidDateString('2100-02-29')).toBe(false);
    expect(isValidDateString('2400-02-29')).toBe(true);
  });

  it('validates 24-hour times', () => {
    expect(isValidTimeString('00:00')).toBe(true);
    expect(isValidTimeString('09:30')).toBe(true);
    expect(isValidTimeString('23:59')).toBe(true);
    expect(isValidTimeString('24:00')).toBe(false);
    expect(isValidTimeString('9:30')).toBe(false);
    expect(isValidTimeString('09:60')).toBe(false);
    expect(isValidTimeString('noon')).toBe(false);
    expect(isValidTimeString(930)).toBe(false);
  });
});

describe('parseAppState / parseAppStateJson', () => {
  it('accepts a complete valid state', () => {
    const state = makeState();
    const result = parseAppState(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state).toEqual(state);
    expect(validateAppState(state).ok).toBe(true);
  });

  it('strips unknown fields at every level', () => {
    const dirty = {
      ...makeState(),
      extraTopLevel: 'drop me',
      topics: makeState().topics.map((topic, index) =>
        index === 0 ? { ...topic, evil: '<script>', nested: { a: 1 } } : topic,
      ),
      sessions: makeState().sessions.map((session) => ({ ...session, injected: true })),
      checkIns: makeState().checkIns.map((checkIn) => ({ ...checkIn, junk: 42 })),
      settings: { ...makeState().settings, theme: 'dark', __proto__: { polluted: true } },
    };

    const result = parseAppState(dirty);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.state).toEqual(makeState());
    expect('extraTopLevel' in result.state).toBe(false);
    expect('evil' in result.state.topics[0]).toBe(false);
    expect('nested' in result.state.topics[0]).toBe(false);
    expect('injected' in result.state.sessions[0]).toBe(false);
    expect('junk' in result.state.checkIns[0]).toBe(false);
    expect('theme' in result.state.settings).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('does not mutate its input', () => {
    const dirty = { ...makeState(), extra: true } as unknown as AppState;
    const snapshot = JSON.stringify(dirty);
    parseAppState(dirty);
    expect(JSON.stringify(dirty)).toBe(snapshot);
  });

  it('requires version 1', () => {
    const state = makeState() as unknown as Record<string, unknown>;
    expect(firstError(JSON.stringify({ ...state, version: 2 }))).toMatch(/version/);
    expect(firstError(JSON.stringify({ ...state, version: '1' }))).toMatch(/version/);
    const { version: _omit, ...missing } = state;
    void _omit;
    expect(firstError(JSON.stringify(missing))).toMatch(/version/);
  });

  it('rejects impossible dates in topics, sessions and check-ins', () => {
    const state = makeState();
    const badTopic = {
      ...state,
      topics: [{ ...state.topics[0], examDate: '2026-02-30' }, state.topics[1]],
    };
    expect(firstError(JSON.stringify(badTopic))).toMatch(/examDate.*2026-02-30/);

    const badSession = {
      ...state,
      sessions: [{ ...state.sessions[0], date: '2025-02-29' }, state.sessions[1]],
    };
    expect(firstError(JSON.stringify(badSession))).toMatch(/date.*2025-02-29/);

    const badCheckIn = {
      ...state,
      checkIns: [{ ...state.checkIns[0], date: '2026-04-31' }],
    };
    expect(firstError(JSON.stringify(badCheckIn))).toMatch(/checkIns\[0\]\.date/);
  });

  it('rejects empty studyDays and invalid settings', () => {
    const state = makeState();
    expect(
      firstError(JSON.stringify({ ...state, settings: { ...state.settings, studyDays: [] } })),
    ).toMatch(/studyDays/);
    expect(
      firstError(
        JSON.stringify({ ...state, settings: { ...state.settings, studyDays: [1, 1, 2] } }),
      ),
    ).toMatch(/duplicate/);
    expect(
      firstError(JSON.stringify({ ...state, settings: { ...state.settings, studyDays: [7] } })),
    ).toMatch(/studyDays/);
    expect(
      firstError(
        JSON.stringify({ ...state, settings: { ...state.settings, dailyMinutes: 10 } }),
      ),
    ).toMatch(/dailyMinutes/);
    expect(
      firstError(
        JSON.stringify({ ...state, settings: { ...state.settings, dailyMinutes: 60.5 } }),
      ),
    ).toMatch(/dailyMinutes/);
    expect(
      firstError(
        JSON.stringify({ ...state, settings: { ...state.settings, startTime: '25:00' } }),
      ),
    ).toMatch(/startTime/);
    expect(firstError(JSON.stringify({ ...state, settings: null }))).toMatch(/settings/);
  });

  it('rejects invalid recall values and optional field types', () => {
    const state = makeState();
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], recall: 'maybe' }, state.sessions[1]],
        }),
      ),
    ).toMatch(/recall/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          checkIns: [{ ...state.checkIns[0], recall: 'nailed' }],
        }),
      ),
    ).toMatch(/recall/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], actualMinutes: 0 }, state.sessions[1]],
        }),
      ),
    ).toMatch(/actualMinutes/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], repairFor: 123 }, state.sessions[1]],
        }),
      ),
    ).toMatch(/repairFor/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], completedAt: 99 }, state.sessions[1]],
        }),
      ),
    ).toMatch(/completedAt/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          checkIns: [{ ...state.checkIns[0], minutes: -1 }],
        }),
      ),
    ).toMatch(/minutes/);
  });

  it('rejects invalid topics and sessions', () => {
    const state = makeState();

    expect(
      firstError(
        JSON.stringify({
          ...state,
          topics: [{ ...state.topics[0], difficulty: 6 }, state.topics[1]],
        }),
      ),
    ).toMatch(/difficulty/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          topics: [{ ...state.topics[0], confidence: 2.5 }, state.topics[1]],
        }),
      ),
    ).toMatch(/confidence/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          topics: [{ ...state.topics[0], name: '   ' }, state.topics[1]],
        }),
      ),
    ).toMatch(/name/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          topics: [state.topics[0], { ...state.topics[1], id: state.topics[0].id }],
        }),
      ),
    ).toMatch(/duplicate topic id/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [state.sessions[0], { ...state.sessions[1], id: 'sess_1' }],
        }),
      ),
    ).toMatch(/duplicate session id/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], startMinute: 1440 }, state.sessions[1]],
        }),
      ),
    ).toMatch(/startMinute/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], duration: 241 }, state.sessions[1]],
        }),
      ),
    ).toMatch(/duration/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], kind: 'cram' }, state.sessions[1]],
        }),
      ),
    ).toMatch(/kind/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], pass: 5 }, state.sessions[1]],
        }),
      ),
    ).toMatch(/pass/);
    expect(
      firstError(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], completed: 'yes' }, state.sessions[1]],
        }),
      ),
    ).toMatch(/completed/);
  });

  it('allows orphan session and check-in topicIds (UI ignores them)', () => {
    const state = makeState();
    const withOrphans: AppState = {
      ...state,
      sessions: [...state.sessions, { ...state.sessions[0], id: 'sess_orphan', topicId: 'gone' }],
      checkIns: [...state.checkIns, { ...state.checkIns[0], id: 'check_orphan', topicId: 'gone' }],
    };
    const result = parseAppState(withOrphans);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.sessions).toHaveLength(3);
  });

  it('reports friendly errors for non-objects and invalid JSON', () => {
    expect(parseAppState(null).ok).toBe(false);
    expect(parseAppState([]).ok).toBe(false);
    expect(parseAppState('hello').ok).toBe(false);
    expect(firstError('{not json')).toMatch(/not valid JSON/);
    expect(parseAppStateJson('').ok).toBe(false);
    expect(parseAppStateJson('   ').ok).toBe(false);
  });

  it('collects multiple errors in one pass', () => {
    const state = makeState();
    const result = parseAppState({
      ...state,
      version: 3,
      topics: [{ ...state.topics[0], examDate: 'nope' }, state.topics[1]],
      checkIns: [],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
    expect(result.errors.some((e) => e.includes('version'))).toBe(true);
    expect(result.errors.some((e) => e.includes('examDate'))).toBe(true);
  });
});

describe('serializeState / parseImportedState', () => {
  it('round-trips through pretty JSON', () => {
    const state = makeState();
    const raw = serializeState(state);
    expect(raw).toContain('\n  "version": 1');
    expect(parseImportedState(raw)).toEqual(state);
    expect(parseAppStateJson(raw)).toEqual({ ok: true, state });
  });

  it('throws a friendly error naming the first specific issue', () => {
    const state = makeState();
    expect(() => parseImportedState('{oops')).toThrow(
      /^That file doesn't look like a Revisit backup\. The file is not valid JSON/,
    );
    expect(() =>
      parseImportedState(JSON.stringify({ ...state, version: 2 })),
    ).toThrow(/^That file doesn't look like a Revisit backup\. version: expected 1/);
    expect(() => parseImportedState('')).toThrow(/^That file doesn't look like a Revisit backup\./);
    expect(() =>
      parseImportedState(
        JSON.stringify({
          ...state,
          topics: [{ ...state.topics[0], examDate: '2026-02-30' }, state.topics[1]],
        }),
      ),
    ).toThrow(/That file doesn't look like a Revisit backup\..*examDate/);
    expect(() =>
      parseImportedState(
        JSON.stringify({
          ...state,
          sessions: [{ ...state.sessions[0], recall: 'nope' }, state.sessions[1]],
        }),
      ),
    ).toThrow(/That file doesn't look like a Revisit backup\..*recall/);
    expect(() => parseImportedState('[]')).toThrow(/^That file doesn't look like a Revisit backup\./);
  });
});

describe('localStorage persistence', () => {
  it('saves, loads and clears state', () => {
    const state = makeState();
    expect(loadState()).toBeNull();

    saveState(state);
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe(JSON.stringify(state));
    expect(loadState()).toEqual(state);

    clearState();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(loadState()).toBeNull();
  });

  it('returns null for corrupt, invalid or stale stored values', () => {
    window.localStorage.setItem(STORAGE_KEY, '{broken');
    expect(loadState()).toBeNull();

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1 }));
    expect(loadState()).toBeNull();

    const state = makeState();
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...state,
        settings: { ...state.settings, studyDays: [] },
      }),
    );
    expect(loadState()).toBeNull();

    window.localStorage.setItem(STORAGE_KEY, 'null');
    expect(loadState()).toBeNull();
  });

  it('never throws when storage fails', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => saveState(makeState())).not.toThrow();
    setItem.mockRestore();

    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(loadState()).toBeNull();
    getItem.mockRestore();

    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(() => clearState()).not.toThrow();
    removeItem.mockRestore();
  });
});
