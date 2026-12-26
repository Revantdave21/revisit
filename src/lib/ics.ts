import type { Session, Settings, Topic } from '../types';
import { todayId } from './dates';
import { isValidDateString } from './validation';

const MAX_LINE_OCTETS = 75;
const encoder = new TextEncoder();

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** RFC 5545 TEXT escaping: backslash, semicolon, comma and newlines. */
export function escapeIcsText(text: string): string {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Fold a content line so no physical line exceeds 75 octets (excluding CRLF).
 * Continuation lines start with a single space. Iterates by Unicode code point
 * so a multi-byte UTF-8 sequence is never split across lines.
 */
export function foldIcsLine(line: string): string {
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line;

  const parts: string[] = [];
  let current = '';
  let currentOctets = 0;
  let limit = MAX_LINE_OCTETS;

  for (const char of line) {
    const octets = encoder.encode(char).length;
    if (currentOctets + octets > limit && current.length > 0) {
      parts.push(current);
      current = char;
      currentOctets = octets;
      limit = MAX_LINE_OCTETS - 1; // continuation lines begin with a space
    } else {
      current += char;
      currentOctets += octets;
    }
  }
  if (current.length > 0) parts.push(current);

  return parts.join('\r\n ');
}

function formatLocalDateTime(date: Date): string {
  return (
    `${String(date.getFullYear()).padStart(4, '0')}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}` +
    `T${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  );
}

function formatUtcDateTime(date: Date): string {
  return (
    `${String(date.getUTCFullYear()).padStart(4, '0')}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/** Local wall-clock start for a session (floating time, no timezone suffix). */
function sessionStart(date: string, startMinute: number): Date {
  const [year, month, day] = date.split('-').map(Number);
  const start = new Date(year, month - 1, day, 0, 0, 0, 0);
  start.setMinutes(start.getMinutes() + startMinute);
  return start;
}

function sessionEnd(start: Date, duration: number): Date {
  const end = new Date(start.getTime());
  end.setMinutes(end.getMinutes() + duration);
  return end;
}

function buildSummary(session: Session, topic: Topic): string {
  if (session.repairFor) return `Repair revisit: ${topic.name}`;
  if (session.kind === 'learn') return `Learn: ${topic.name}`;
  return `Revisit: ${topic.name}`;
}

function buildDescription(session: Session, topic: Topic): string {
  const kindLabel = session.kind === 'learn' ? 'Learn' : 'Revisit';
  return [
    `Subject: ${topic.subject}`,
    `Pass: ${session.pass} (${kindLabel})`,
    `Duration: ${session.duration} minutes`,
    'Active recall: close your notes and explain it from memory.',
  ].join('\n');
}

/**
 * Build an RFC 5545 calendar (.ics) for upcoming, incomplete sessions.
 * Events use floating local times so they land at the planned wall-clock slot.
 */
export function buildIcs(
  sessions: Session[],
  topics: Topic[],
  settings: Settings,
  today: string = todayId(),
  now: Date = new Date(),
): string {
  const topicById = new Map<string, Topic>();
  for (const topic of topics) topicById.set(topic.id, topic);

  const upcoming = sessions
    .filter(
      (session) =>
        session &&
        !session.completed &&
        isValidDateString(session.date) &&
        session.date >= today &&
        topicById.has(session.topicId),
    )
    .slice()
    // Stable sort: only by date then start time, so equal slots keep input order.
    .sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);

  const dtstamp = formatUtcDateTime(now);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Revisit//Study Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(`Revisit — ${settings.examLabel}`)}`,
  ];

  for (const session of upcoming) {
    const topic = topicById.get(session.topicId);
    if (!topic) continue;
    const start = sessionStart(session.date, session.startMinute);
    const end = sessionEnd(start, session.duration);
    const uid = `${String(session.id).replace(/[\r\n]/g, '')}@revisit.local`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtstamp}`);
    lines.push(`DTSTART:${formatLocalDateTime(start)}`);
    lines.push(`DTEND:${formatLocalDateTime(end)}`);
    lines.push(`SUMMARY:${escapeIcsText(buildSummary(session, topic))}`);
    lines.push(`DESCRIPTION:${escapeIcsText(buildDescription(session, topic))}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
