import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayOfWeek,
  diffDays,
  formatLongDate,
  formatMinutes,
  formatShortDate,
  formatTime,
  getWeekDays,
  monthGrid,
  nextStudyDay,
  parseDateId,
  startOfWeek,
  timeStringToMinutes,
  toDateId,
  todayId,
} from './dates';

describe('toDateId / todayId / parseDateId', () => {
  it('formats a Date as a local YYYY-MM-DD id with zero padding', () => {
    expect(toDateId(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(toDateId(new Date(2026, 11, 31))).toBe('2026-12-31');
    expect(toDateId(new Date(2028, 1, 29))).toBe('2028-02-29');
  });

  it('uses the local calendar day even late at night or early in the morning', () => {
    expect(toDateId(new Date(2026, 6, 4, 23, 59, 59))).toBe('2026-07-04');
    expect(toDateId(new Date(2026, 6, 4, 0, 0, 0))).toBe('2026-07-04');
  });

  it('todayId formats the supplied clock in local time', () => {
    expect(todayId(new Date(2026, 0, 12, 18, 30))).toBe('2026-01-12');
    expect(todayId(new Date(2026, 0, 12, 0, 0))).toBe('2026-01-12');
  });

  it('todayId defaults to the current local date', () => {
    expect(todayId()).toBe(toDateId(new Date()));
    expect(todayId()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('parseDateId returns local midnight for that calendar day', () => {
    const date = parseDateId('2026-03-15');
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(2);
    expect(date.getDate()).toBe(15);
    expect(date.getHours()).toBe(0);
    expect(date.getMinutes()).toBe(0);
    expect(date.getSeconds()).toBe(0);
    expect(date.getMilliseconds()).toBe(0);
    expect(toDateId(date)).toBe('2026-03-15');
  });

  it('round-trips ids through parseDateId and toDateId', () => {
    for (const id of ['2025-12-31', '2026-01-01', '2028-02-29', '2026-03-08', '2026-11-01']) {
      expect(toDateId(parseDateId(id))).toBe(id);
    }
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-04-30', 1)).toBe('2026-05-01');
  });

  it('handles leap years', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01');
    expect(addDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('is a no-op for zero', () => {
    expect(addDays('2026-07-04', 0)).toBe('2026-07-04');
  });

  it('keeps calendar days across DST transitions (March and November)', () => {
    // US DST starts 2026-03-08 and ends 2026-11-01; results must stay on local midnight days.
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-03-09', -2)).toBe('2026-03-07');
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-10-31', 2)).toBe('2026-11-02');
    expect(addDays('2026-11-02', -2)).toBe('2026-10-31');
  });

  it('handles large offsets', () => {
    expect(addDays('2026-01-01', 365)).toBe('2027-01-01');
    expect(addDays('2028-01-01', 366)).toBe('2029-01-01');
    expect(addDays('2026-01-01', 30)).toBe('2026-01-31');
  });
});

describe('diffDays', () => {
  it('returns to − from in whole days', () => {
    expect(diffDays('2026-01-01', '2026-01-31')).toBe(30);
    expect(diffDays('2026-01-31', '2026-01-01')).toBe(-30);
    expect(diffDays('2026-01-01', '2026-01-01')).toBe(0);
    expect(diffDays('2025-12-31', '2026-01-01')).toBe(1);
    expect(diffDays('2026-01-01', '2027-01-01')).toBe(365);
    expect(diffDays('2028-01-01', '2029-01-01')).toBe(366);
  });

  it('handles leap days', () => {
    expect(diffDays('2028-02-28', '2028-03-01')).toBe(2);
    expect(diffDays('2026-02-28', '2026-03-01')).toBe(1);
    expect(diffDays('2028-02-29', '2028-03-01')).toBe(1);
  });

  it('is exact across DST transitions', () => {
    expect(diffDays('2026-03-07', '2026-03-09')).toBe(2);
    expect(diffDays('2026-03-09', '2026-03-07')).toBe(-2);
    expect(diffDays('2026-10-31', '2026-11-02')).toBe(2);
    expect(diffDays('2026-03-01', '2026-04-01')).toBe(31);
  });

  it('agrees with addDays over a long span', () => {
    for (let offset = -400; offset <= 400; offset += 37) {
      const moved = addDays('2026-03-08', offset);
      expect(diffDays('2026-03-08', moved)).toBe(offset);
    }
  });
});

describe('dayOfWeek', () => {
  it('returns 0 for Sunday through 6 for Saturday', () => {
    expect(dayOfWeek('2026-01-04')).toBe(0); // Sunday
    expect(dayOfWeek('2026-01-05')).toBe(1); // Monday
    expect(dayOfWeek('2026-01-01')).toBe(4); // Thursday
    expect(dayOfWeek('2026-12-25')).toBe(5); // Friday
    expect(dayOfWeek('2025-12-31')).toBe(3); // Wednesday
    expect(dayOfWeek('2028-02-29')).toBe(2); // Tuesday
  });
});

describe('nextStudyDay', () => {
  const monWedFri = [1, 3, 5];

  it('finds the next allowed weekday strictly after id by default', () => {
    expect(nextStudyDay('2026-01-02', monWedFri)).toBe('2026-01-05'); // Fri -> Mon
    expect(nextStudyDay('2026-01-05', monWedFri)).toBe('2026-01-07'); // Mon -> Wed
    expect(nextStudyDay('2026-01-07', monWedFri)).toBe('2026-01-09'); // Wed -> Fri
  });

  it('can include the day itself when it is a study day', () => {
    expect(nextStudyDay('2026-01-02', monWedFri, true)).toBe('2026-01-02');
    expect(nextStudyDay('2026-01-03', monWedFri, true)).toBe('2026-01-05'); // Sat -> Mon
    expect(nextStudyDay('2026-01-02', monWedFri, false)).toBe('2026-01-05');
  });

  it('wraps around the week for a single study day', () => {
    expect(nextStudyDay('2026-01-05', [0])).toBe('2026-01-11'); // Mon -> next Sun
    expect(nextStudyDay('2026-01-05', [6])).toBe('2026-01-10'); // Mon -> Sat
    expect(nextStudyDay('2026-01-10', [6], true)).toBe('2026-01-10');
    expect(nextStudyDay('2026-01-10', [6], false)).toBe('2026-01-17');
  });

  it('treats an empty studyDays list as every day', () => {
    expect(nextStudyDay('2026-01-05', [])).toBe('2026-01-06');
    expect(nextStudyDay('2026-01-05', [], true)).toBe('2026-01-05');
    expect(nextStudyDay('2026-01-10', [])).toBe('2026-01-11');
    expect(nextStudyDay('2026-12-31', [])).toBe('2027-01-01');
  });
});

describe('formatShortDate', () => {
  const today = '2026-01-12'; // Monday

  it('uses relative words for today, tomorrow and yesterday', () => {
    expect(formatShortDate('2026-01-12', today)).toBe('Today');
    expect(formatShortDate('2026-01-13', today)).toBe('Tomorrow');
    expect(formatShortDate('2026-01-11', today)).toBe('Yesterday');
  });

  it('formats other days as "Weekday, D Mon"', () => {
    expect(formatShortDate('2026-01-14', today)).toBe('Wed, 14 Jan');
    expect(formatShortDate('2026-01-10', today)).toBe('Sat, 10 Jan');
    expect(formatShortDate('2026-01-15', today)).toBe('Thu, 15 Jan');
    expect(formatShortDate('2025-12-31', today)).toBe('Wed, 31 Dec');
    expect(formatShortDate('2026-02-01', today)).toBe('Sun, 1 Feb');
    expect(formatShortDate('2026-12-25', today)).toBe('Fri, 25 Dec');
  });

  it('does not repeat the year', () => {
    expect(formatShortDate('2027-01-12', today)).toBe('Tue, 12 Jan');
    expect(formatShortDate('2027-01-13', today)).toBe('Wed, 13 Jan');
  });

  it('defaults today to the current date', () => {
    expect(formatShortDate(todayId())).toBe('Today');
    expect(formatShortDate(addDays(todayId(), 1))).toBe('Tomorrow');
    expect(formatShortDate(addDays(todayId(), -1))).toBe('Yesterday');
  });
});

describe('formatLongDate', () => {
  it('formats a full weekday, day, month and year', () => {
    expect(formatLongDate('2026-01-12')).toBe('Monday, 12 January 2026');
    expect(formatLongDate('2026-12-25')).toBe('Friday, 25 December 2026');
    expect(formatLongDate('2028-02-29')).toBe('Tuesday, 29 February 2028');
    expect(formatLongDate('2026-01-01')).toBe('Thursday, 1 January 2026');
    expect(formatLongDate('2026-06-01')).toBe('Monday, 1 June 2026');
    expect(formatLongDate('2027-02-01')).toBe('Monday, 1 February 2027');
  });
});

describe('startOfWeek / getWeekDays', () => {
  it('defaults to Monday-first weeks', () => {
    expect(startOfWeek('2026-01-14')).toBe('2026-01-12'); // Wed -> Mon
    expect(startOfWeek('2026-01-12')).toBe('2026-01-12'); // Mon -> itself
    expect(startOfWeek('2026-01-18')).toBe('2026-01-12'); // Sun -> Mon
    expect(startOfWeek('2026-01-01')).toBe('2025-12-29'); // crosses a year
  });

  it('supports Sunday-first and other week starts', () => {
    expect(startOfWeek('2026-01-14', 0)).toBe('2026-01-11');
    expect(startOfWeek('2026-01-12', 0)).toBe('2026-01-11');
    expect(startOfWeek('2026-01-11', 0)).toBe('2026-01-11');
    expect(startOfWeek('2026-01-14', 6)).toBe('2026-01-10');
    expect(startOfWeek('2026-01-14', 3)).toBe('2026-01-14');
  });

  it('returns seven consecutive ids from the week start', () => {
    expect(getWeekDays('2026-01-14')).toEqual([
      '2026-01-12',
      '2026-01-13',
      '2026-01-14',
      '2026-01-15',
      '2026-01-16',
      '2026-01-17',
      '2026-01-18',
    ]);
    expect(getWeekDays('2026-01-12', 0)).toEqual([
      '2026-01-11',
      '2026-01-12',
      '2026-01-13',
      '2026-01-14',
      '2026-01-15',
      '2026-01-16',
      '2026-01-17',
    ]);
    expect(getWeekDays('2026-01-01')).toEqual([
      '2025-12-29',
      '2025-12-30',
      '2025-12-31',
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
    ]);
  });
});

describe('formatMinutes', () => {
  it('formats minutes under an hour', () => {
    expect(formatMinutes(45)).toBe('45m');
    expect(formatMinutes(5)).toBe('5m');
    expect(formatMinutes(59)).toBe('59m');
  });

  it('formats whole hours without minutes', () => {
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(120)).toBe('2h');
    expect(formatMinutes(600)).toBe('10h');
  });

  it('formats hours and minutes', () => {
    expect(formatMinutes(80)).toBe('1h 20m');
    expect(formatMinutes(125)).toBe('2h 5m');
    expect(formatMinutes(61)).toBe('1h 1m');
  });

  it('handles zero and negatives as 0m', () => {
    expect(formatMinutes(0)).toBe('0m');
    expect(formatMinutes(-10)).toBe('0m');
  });
});

describe('formatTime / timeStringToMinutes', () => {
  it('formats minutes from midnight as a 12-hour clock', () => {
    expect(formatTime(0)).toBe('12:00 AM');
    expect(formatTime(540)).toBe('9:00 AM');
    expect(formatTime(60)).toBe('1:00 AM');
    expect(formatTime(720)).toBe('12:00 PM');
    expect(formatTime(750)).toBe('12:30 PM');
    expect(formatTime(810)).toBe('1:30 PM');
    expect(formatTime(1439)).toBe('11:59 PM');
    expect(formatTime(1140)).toBe('7:00 PM');
  });

  it('parses HH:MM into minutes from midnight', () => {
    expect(timeStringToMinutes('00:00')).toBe(0);
    expect(timeStringToMinutes('09:00')).toBe(540);
    expect(timeStringToMinutes('9:05')).toBe(545);
    expect(timeStringToMinutes('13:45')).toBe(825);
    expect(timeStringToMinutes('23:59')).toBe(1439);
  });

  it('pairs with formatTime for 24-hour clock inputs', () => {
    expect(formatTime(timeStringToMinutes('00:00'))).toBe('12:00 AM');
    expect(formatTime(timeStringToMinutes('09:05'))).toBe('9:05 AM');
    expect(formatTime(timeStringToMinutes('12:00'))).toBe('12:00 PM');
    expect(formatTime(timeStringToMinutes('13:30'))).toBe('1:30 PM');
    expect(formatTime(timeStringToMinutes('19:00'))).toBe('7:00 PM');
    expect(formatTime(timeStringToMinutes('23:59'))).toBe('11:59 PM');
  });

  it('falls back to 0 for malformed clock strings', () => {
    expect(timeStringToMinutes('')).toBe(0);
    expect(timeStringToMinutes('noon')).toBe(0);
  });
});

describe('monthGrid', () => {
  function checkGrid(cells: ReturnType<typeof monthGrid>) {
    expect(cells).toHaveLength(42);
    expect(dayOfWeek(cells[0].dateId)).toBe(1); // Monday-first
    for (let i = 1; i < cells.length; i += 1) {
      expect(diffDays(cells[i - 1].dateId, cells[i].dateId)).toBe(1);
      expect(cells[i].day).toBe(parseDateId(cells[i].dateId).getDate());
    }
  }

  it('lays out January 2026 (starts on Thursday)', () => {
    const cells = monthGrid(2026, 0);
    checkGrid(cells);
    expect(cells[0]).toEqual({ dateId: '2025-12-29', day: 29, inMonth: false });
    expect(cells[3]).toEqual({ dateId: '2026-01-01', day: 1, inMonth: true });
    expect(cells[33]).toEqual({ dateId: '2026-01-31', day: 31, inMonth: true });
    expect(cells[34]).toEqual({ dateId: '2026-02-01', day: 1, inMonth: false });
    expect(cells[41]).toEqual({ dateId: '2026-02-08', day: 8, inMonth: false });
    expect(cells.filter((c) => c.inMonth)).toHaveLength(31);
  });

  it('lays out June 2026 (starts on Monday, no leading days)', () => {
    const cells = monthGrid(2026, 5);
    checkGrid(cells);
    expect(cells[0]).toEqual({ dateId: '2026-06-01', day: 1, inMonth: true });
    expect(cells[29]).toEqual({ dateId: '2026-06-30', day: 30, inMonth: true });
    expect(cells[30]).toEqual({ dateId: '2026-07-01', day: 1, inMonth: false });
    expect(cells[41]).toEqual({ dateId: '2026-07-12', day: 12, inMonth: false });
    expect(cells.filter((c) => c.inMonth)).toHaveLength(30);
  });

  it('lays out February 2028 with 29 leap days', () => {
    const cells = monthGrid(2028, 1);
    checkGrid(cells);
    expect(cells[0]).toEqual({ dateId: '2028-01-31', day: 31, inMonth: false });
    expect(cells[1]).toEqual({ dateId: '2028-02-01', day: 1, inMonth: true });
    expect(cells[29]).toEqual({ dateId: '2028-02-29', day: 29, inMonth: true });
    expect(cells[30]).toEqual({ dateId: '2028-03-01', day: 1, inMonth: false });
    expect(cells[41]).toEqual({ dateId: '2028-03-12', day: 12, inMonth: false });
    expect(cells.filter((c) => c.inMonth)).toHaveLength(29);
  });

  it('lays out February 2027 (starts on Monday, 28 days)', () => {
    const cells = monthGrid(2027, 1);
    checkGrid(cells);
    expect(cells[0]).toEqual({ dateId: '2027-02-01', day: 1, inMonth: true });
    expect(cells[27]).toEqual({ dateId: '2027-02-28', day: 28, inMonth: true });
    expect(cells[28]).toEqual({ dateId: '2027-03-01', day: 1, inMonth: false });
    expect(cells[41]).toEqual({ dateId: '2027-03-14', day: 14, inMonth: false });
    expect(cells.filter((c) => c.inMonth)).toHaveLength(28);
  });

  it('lays out December 2026 across the year boundary', () => {
    const cells = monthGrid(2026, 11);
    checkGrid(cells);
    expect(cells[0]).toEqual({ dateId: '2026-11-30', day: 30, inMonth: false });
    expect(cells[1]).toEqual({ dateId: '2026-12-01', day: 1, inMonth: true });
    expect(cells[31]).toEqual({ dateId: '2026-12-31', day: 31, inMonth: true });
    expect(cells[32]).toEqual({ dateId: '2027-01-01', day: 1, inMonth: false });
    expect(cells[41]).toEqual({ dateId: '2027-01-10', day: 10, inMonth: false });
    expect(cells.filter((c) => c.inMonth)).toHaveLength(31);
  });
});
