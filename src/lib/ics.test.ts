import { describe, expect, it } from 'vitest';
import type { Session, Settings, Topic } from '../types';
import { buildIcs, escapeIcsText, foldIcsLine } from './ics';

const encoder = new TextEncoder();

const settings: Settings = {
  name: 'Revant',
  examLabel: 'End-semester exams',
  dailyMinutes: 90,
  startTime: '09:00',
  studyDays: [1, 2, 3, 4, 5, 6],
};

function makeTopic(overrides: Partial<Topic> = {}): Topic {
  return {
    id: 'topic_os_deadlock',
    name: 'Deadlock & scheduling',
    subject: 'Operating Systems',
    examDate: '2026-04-10',
    difficulty: 5,
    confidence: 2,
    createdAt: '2026-03-01T08:00:00.000Z',
    ...overrides,
  };
}

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'sess_1',
    topicId: 'topic_os_deadlock',
    date: '2026-03-02',
    startMinute: 540,
    duration: 45,
    kind: 'learn',
    pass: 1,
    completed: false,
    ...overrides,
  };
}

function unfold(ics: string): string[] {
  const physical = ics.split('\r\n');
  const logical: string[] = [];
  for (const line of physical) {
    if (line.startsWith(' ') && logical.length > 0) {
      logical[logical.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      logical.push(line);
    }
  }
  return logical;
}

function eventBlocks(ics: string): string[][] {
  const lines = unfold(ics);
  const events: string[][] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') current = [];
    else if (line === 'END:VEVENT' && current) {
      events.push(current);
      current = null;
    } else if (current) current.push(line);
  }
  return events;
}

function prop(event: string[], name: string): string | undefined {
  const prefix = `${name}:`;
  const found = event.find((line) => line.startsWith(prefix));
  return found?.slice(prefix.length);
}

describe('escapeIcsText', () => {
  it('escapes backslash, semicolon, comma and newlines per RFC 5545', () => {
    expect(escapeIcsText('Deadlock & scheduling')).toBe('Deadlock & scheduling');
    expect(escapeIcsText('a,b;c\\d')).toBe('a\\,b\\;c\\\\d');
    expect(escapeIcsText('line one\nline two')).toBe('line one\\nline two');
    expect(escapeIcsText('windows\r\nline')).toBe('windows\\nline');
    expect(escapeIcsText('carriage\rreturn')).toBe('carriage\\nreturn');
    expect(escapeIcsText('a\\,b')).toBe('a\\\\\\,b');
  });
});

describe('foldIcsLine', () => {
  it('leaves short lines untouched', () => {
    expect(foldIcsLine('SUMMARY:Short')).toBe('SUMMARY:Short');
    const exactly75 = `X:${'a'.repeat(73)}`;
    expect(encoder.encode(exactly75).length).toBe(75);
    expect(foldIcsLine(exactly75)).toBe(exactly75);
  });

  it('folds long ASCII lines at 75 octets with a leading space on continuations', () => {
    const line = `DESCRIPTION:${'a'.repeat(200)}`;
    const folded = foldIcsLine(line);
    const physical = folded.split('\r\n');
    expect(physical.length).toBeGreaterThan(2);
    expect(encoder.encode(physical[0]).length).toBe(75);
    for (const part of physical.slice(1)) {
      expect(part.startsWith(' ')).toBe(true);
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
    }
    expect(physical.map((p, i) => (i === 0 ? p : p.slice(1))).join('')).toBe(line);
  });

  it('never splits multi-byte characters', () => {
    // Each emoji is 4 UTF-8 octets; a naive byte split would corrupt them.
    const line = `SUMMARY:${'📚'.repeat(60)}`;
    const folded = foldIcsLine(line);
    const physical = folded.split('\r\n');
    for (const part of physical) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
      expect(part).not.toContain('\uFFFD');
    }
    const rejoined = physical.map((p, i) => (i === 0 ? p : p.slice(1))).join('');
    expect(rejoined).toBe(line);
    expect(Array.from(rejoined).filter((c) => c === '📚')).toHaveLength(60);
  });

  it('handles 3-byte and 4-byte characters mixed with ASCII at the boundary', () => {
    const line = `SUMMARY:${'a'.repeat(70)}é€😀漢字テスト${'b'.repeat(40)}`;
    const folded = foldIcsLine(line);
    for (const part of folded.split('\r\n')) {
      expect(encoder.encode(part).length).toBeLessThanOrEqual(75);
      expect(part).not.toContain('\uFFFD');
    }
    const rejoined = folded
      .split('\r\n')
      .map((p, i) => (i === 0 ? p : p.slice(1)))
      .join('');
    expect(rejoined).toBe(line);
  });
});

describe('buildIcs', () => {
  const now = new Date(Date.UTC(2026, 2, 1, 12, 34, 56));

  it('produces CRLF-delimited VCALENDAR structure with calendar headers', () => {
    const ics = buildIcs([makeSession()], [makeTopic()], settings, '2026-03-01', now);

    expect(ics.endsWith('\r\n')).toBe(true);
    // Every LF is preceded by CR, and no bare CR exists.
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);

    const lines = unfold(ics);
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines[lines.length - 1]).toBe('END:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('PRODID:-//Revisit//Study Planner//EN');
    expect(lines).toContain('CALSCALE:GREGORIAN');
    expect(lines).toContain('METHOD:PUBLISH');
    expect(lines).toContain('X-WR-CALNAME:Revisit — End-semester exams');
    expect(lines.filter((l) => l === 'BEGIN:VEVENT')).toHaveLength(1);
    expect(lines.filter((l) => l === 'END:VEVENT')).toHaveLength(1);
    expect(lines.indexOf('BEGIN:VCALENDAR')).toBeLessThan(lines.indexOf('BEGIN:VEVENT'));
    expect(lines.indexOf('END:VEVENT')).toBeLessThan(lines.indexOf('END:VCALENDAR'));
  });

  it('builds a valid empty calendar when there are no sessions', () => {
    const ics = buildIcs([], [makeTopic()], settings, '2026-03-01', now);
    expect(ics.endsWith('\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
    expect(ics).not.toContain('BEGIN:VEVENT');
    const lines = unfold(ics);
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines[lines.length - 1]).toBe('END:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
  });

  it('includes upcoming incomplete sessions and skips completed, past and orphan sessions', () => {
    const topics = [makeTopic(), makeTopic({ id: 'topic_dbms_norm', name: 'Normalization' })];
    const sessions = [
      makeSession({ id: 'upcoming_today', date: '2026-03-01', startMinute: 600, completed: false }),
      makeSession({ id: 'upcoming_future', date: '2026-03-05', topicId: 'topic_dbms_norm' }),
      makeSession({ id: 'done', date: '2026-03-02', completed: true }),
      makeSession({ id: 'past', date: '2026-02-28', completed: false }),
      makeSession({ id: 'orphan', date: '2026-03-03', topicId: 'missing_topic' }),
    ];

    const ics = buildIcs(sessions, topics, settings, '2026-03-01', now);
    const events = eventBlocks(ics);
    expect(events).toHaveLength(2);
    const uids = events.map((event) => prop(event, 'UID'));
    expect(uids).toEqual(['upcoming_today@revisit.local', 'upcoming_future@revisit.local']);
  });

  it('sorts events by date and start time', () => {
    const sessions = [
      makeSession({ id: 'late', date: '2026-03-04', startMinute: 420 }),
      makeSession({ id: 'early', date: '2026-03-02', startMinute: 660 }),
      makeSession({ id: 'first', date: '2026-03-02', startMinute: 540 }),
    ];
    const events = eventBlocks(buildIcs(sessions, [makeTopic()], settings, '2026-03-01', now));
    expect(events.map((event) => prop(event, 'UID'))).toEqual([
      'first@revisit.local',
      'early@revisit.local',
      'late@revisit.local',
    ]);
  });

  it('keeps input order for sessions sharing the same date and startMinute', () => {
    const sessions = [
      makeSession({ id: 'z_first_in', date: '2026-03-02', startMinute: 540 }),
      makeSession({ id: 'a_second_in', date: '2026-03-02', startMinute: 540 }),
      makeSession({ id: 'm_third_in', date: '2026-03-02', startMinute: 540 }),
    ];
    const events = eventBlocks(buildIcs(sessions, [makeTopic()], settings, '2026-03-01', now));
    expect(events.map((event) => prop(event, 'UID'))).toEqual([
      'z_first_in@revisit.local',
      'a_second_in@revisit.local',
      'm_third_in@revisit.local',
    ]);
  });

  it('uses floating local DTSTART/DTEND with correct duration and midnight rollover', () => {
    const topics = [makeTopic()];
    const morning = makeSession({
      id: 'morning',
      date: '2026-03-02',
      startMinute: 9 * 60 + 5,
      duration: 45,
    });
    const lateNight = makeSession({
      id: 'latenight',
      date: '2026-03-03',
      startMinute: 23 * 60 + 30,
      duration: 60,
      kind: 'revisit',
      pass: 2,
    });
    const monthEnd = makeSession({
      id: 'monthend',
      date: '2026-03-31',
      startMinute: 23 * 60 + 50,
      duration: 40,
    });

    const events = eventBlocks(
      buildIcs([lateNight, monthEnd, morning], topics, settings, '2026-03-01', now),
    );
    expect(events).toHaveLength(3);

    expect(prop(events[0], 'DTSTART')).toBe('20260302T090500');
    expect(prop(events[0], 'DTEND')).toBe('20260302T095000');

    // No Z suffix on DTSTART/DTEND: floating local time.
    expect(prop(events[1], 'DTSTART')).toBe('20260303T233000');
    expect(prop(events[1], 'DTEND')).toBe('20260304T003000');
    expect(prop(events[1], 'DTSTART')).not.toMatch(/Z$/);

    // Rolls across a month boundary too.
    expect(prop(events[2], 'DTSTART')).toBe('20260331T235000');
    expect(prop(events[2], 'DTEND')).toBe('20260401T003000');
  });

  it('formats DTSTAMP in UTC deterministically from the provided now', () => {
    const a = buildIcs([makeSession()], [makeTopic()], settings, '2026-03-01', now);
    const b = buildIcs([makeSession()], [makeTopic()], settings, '2026-03-01', now);
    expect(a).toBe(b);
    const [event] = eventBlocks(a);
    expect(prop(event, 'DTSTAMP')).toBe('20260301T123456Z');

    const other = buildIcs(
      [makeSession()],
      [makeTopic()],
      settings,
      '2026-03-01',
      new Date(Date.UTC(2026, 11, 31, 23, 59, 59)),
    );
    expect(prop(eventBlocks(other)[0], 'DTSTAMP')).toBe('20261231T235959Z');
  });

  it('builds SUMMARY for learn, revisit and repair sessions', () => {
    const sessions = [
      makeSession({ id: 's_learn', kind: 'learn', pass: 1, startMinute: 540 }),
      makeSession({ id: 's_revisit', kind: 'revisit', pass: 2, startMinute: 570 }),
      makeSession({
        id: 's_repair',
        kind: 'revisit',
        pass: 0,
        repairFor: 's_revisit',
        startMinute: 600,
      }),
    ];
    const events = eventBlocks(buildIcs(sessions, [makeTopic()], settings, '2026-03-01', now));
    expect(prop(events[0], 'SUMMARY')).toBe('Learn: Deadlock & scheduling');
    expect(prop(events[1], 'SUMMARY')).toBe('Revisit: Deadlock & scheduling');
    expect(prop(events[2], 'SUMMARY')).toBe('Repair revisit: Deadlock & scheduling');
  });

  it('includes a DESCRIPTION with subject, pass/kind, duration and active recall prompt', () => {
    const events = eventBlocks(
      buildIcs(
        [makeSession({ kind: 'revisit', pass: 3, duration: 35 })],
        [makeTopic()],
        settings,
        '2026-03-01',
        now,
      ),
    );
    const description = prop(events[0], 'DESCRIPTION') ?? '';
    expect(description).toContain('Operating Systems');
    expect(description).toContain('Pass: 3 (Revisit)');
    expect(description).toContain('Duration: 35 minutes');
    expect(description).toContain('Active recall: close your notes and explain it from memory.');
    expect(description).toContain('\\n');
  });

  it('escapes commas, semicolons, backslashes and newlines in TEXT values', () => {
    const trickyTopic = makeTopic({
      name: 'Sorting; searching, and\\hashing\nwith notes',
      subject: 'Algorithms, part; 2',
    });
    const ics = buildIcs(
      [makeSession({ id: 'tricky', kind: 'learn' })],
      [trickyTopic],
      { ...settings, examLabel: 'Mid-term; part 1, round 2' },
      '2026-03-01',
      now,
    );

    // No raw newline may appear inside a logical line (only CRLF separators).
    for (const line of ics.split('\r\n')) {
      expect(line).not.toMatch(/[\r\n]/);
    }
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);

    const lines = unfold(ics);
    expect(lines).toContain('X-WR-CALNAME:Revisit — Mid-term\\; part 1\\, round 2');
    const [event] = eventBlocks(ics);
    expect(prop(event, 'SUMMARY')).toBe(
      'Learn: Sorting\\; searching\\, and\\\\hashing\\nwith notes',
    );
    expect(prop(event, 'DESCRIPTION')).toContain('Subject: Algorithms\\, part\\; 2');
  });

  it('folds long Unicode titles so every physical line stays within 75 octets', () => {
    const longName = `Graphs, trees & heaps: ${'最短経路アルゴリズムと動的計画法📚'.repeat(6)}`;
    const topic = makeTopic({ name: longName, subject: 'Data Structures & Algorithms' });
    const ics = buildIcs([makeSession({ id: 'long' })], [topic], settings, '2026-03-01', now);

    expect(ics.endsWith('\r\n')).toBe(true);
    const physical = ics.split('\r\n');
    expect(physical[physical.length - 1]).toBe('');
    for (const line of physical.slice(0, -1)) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
      expect(line).not.toContain('\uFFFD');
    }
    expect(ics).toContain('\r\n ');

    const [event] = eventBlocks(ics);
    const expectedSummary = escapeIcsText(`Learn: ${longName}`);
    expect(prop(event, 'SUMMARY')).toBe(expectedSummary);
    expect(prop(event, 'UID')).toBe('long@revisit.local');
  });

  it('defaults today to todayId() and accepts a fixed now', () => {
    const ics = buildIcs([makeSession({ id: 'x' })], [makeTopic()], settings, undefined, now);
    const lines = unfold(ics);
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines[lines.length - 1]).toBe('END:VCALENDAR');
  });
});
