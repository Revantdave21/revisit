import { useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CalendarDays,
  Coffee,
  DatabaseBackup,
  Download,
  Leaf,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  UserRound,
  Zap,
} from 'lucide-react';
import type { AppState, Energy, Settings } from '../types';
import { formatTime, timeStringToMinutes } from '../lib/dates';
import {
  ENERGY_FACTORS,
  SESSION_DURATIONS,
  getBlockCount,
  getBlockDuration,
} from '../lib/engine';
import { parseImportedState, serializeState } from '../lib/storage';
import {
  ENERGY_HINTS,
  ENERGY_LABELS,
  Modal,
  ModalCloseButton,
  cx,
  downloadFile,
} from './ui';

export interface SettingsSavePayload {
  settings: Settings;
  name: string;
  examLabel: string;
}

interface SettingsModalProps {
  state: AppState;
  energy: Energy;
  today: string;
  onClose: () => void;
  onSave: (payload: SettingsSavePayload) => void;
  onImport: (imported: AppState) => void;
  onLoadSample: () => void;
  onReset: () => void;
}

interface StudyDayOption {
  value: number;
  short: string;
  long: string;
}

/** Monday-first week, matching getWeekDays(today, 1). */
const STUDY_DAY_OPTIONS: readonly StudyDayOption[] = [
  { value: 1, short: 'Mon', long: 'Monday' },
  { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' },
  { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 0, short: 'Sun', long: 'Sunday' },
];

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function readFileText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () =>
      reject(new Error('Could not read that file. Try exporting a fresh backup and importing it again.'));
    reader.readAsText(file);
  });
}

function sanitizeSettings(
  dailyMinutes: number,
  startTime: string,
  studyDays: number[],
  name: string,
  examLabel: string,
): Settings {
  const clampedMinutes = Math.min(240, Math.max(30, Math.round(Number.isFinite(dailyMinutes) ? dailyMinutes : 90)));
  const snappedMinutes = Math.min(240, Math.max(30, Math.round(clampedMinutes / 15) * 15));
  const safeTime = TIME_RE.test(startTime) ? startTime : '09:00';
  const allowed = new Set(STUDY_DAY_OPTIONS.map((day) => day.value));
  const uniqueDays = Array.from(new Set(studyDays.filter((day) => allowed.has(day)))).sort(
    (a, b) => a - b,
  );
  return {
    name: name.trim() || 'there',
    examLabel: examLabel.trim() || 'Exam season',
    dailyMinutes: snappedMinutes,
    startTime: safeTime,
    studyDays: uniqueDays,
  };
}

export function SettingsModal({
  state,
  energy,
  today,
  onClose,
  onSave,
  onImport,
  onLoadSample,
  onReset,
}: SettingsModalProps) {
  const uid = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState(state.settings.name);
  const [examLabel, setExamLabel] = useState(state.settings.examLabel);
  const [dailyMinutes, setDailyMinutes] = useState(state.settings.dailyMinutes);
  const [startTime, setStartTime] = useState(state.settings.startTime || '09:00');
  const [studyDays, setStudyDays] = useState<number[]>(() => [...state.settings.studyDays]);
  const [importError, setImportError] = useState<string | null>(null);
  const [dataMessage, setDataMessage] = useState<string | null>(null);

  const noStudyDays = studyDays.length === 0;
  const blockDuration = getBlockDuration(energy);
  const blockCount = noStudyDays ? 0 : getBlockCount(dailyMinutes, energy);

  const toggleDay = (day: number) => {
    setStudyDays((previous) =>
      previous.includes(day)
        ? previous.filter((value) => value !== day)
        : [...previous, day].sort((a, b) => a - b),
    );
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (noStudyDays) return;
    const settings = sanitizeSettings(dailyMinutes, startTime, studyDays, name, examLabel);
    onSave({ settings, name: settings.name, examLabel: settings.examLabel });
  };

  const handleExport = () => {
    downloadFile(`revisit-backup-${today}.json`, serializeState(state), 'application/json');
    setDataMessage('Backup exported. Keep it somewhere safe.');
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setImportError(null);
    setDataMessage(null);
    try {
      const raw = await readFileText(file);
      const imported = parseImportedState(raw);
      const confirmed = window.confirm('Replace your current plan with this backup?');
      if (!confirmed) return;
      onImport(imported);
    } catch (error) {
      setImportError(
        error instanceof Error && error.message
          ? error.message
          : 'That file could not be imported. Choose a Revisit backup (.json).',
      );
    }
  };

  const handleLoadSample = () => {
    const confirmed = window.confirm(
      'Replace your current plan with the sample plan? Your current topics and check-ins will be swapped out.',
    );
    if (confirmed) onLoadSample();
  };

  const handleReset = () => {
    const confirmed = window.confirm(
      'Reset everything? This removes all topics, sessions and check-ins from this browser and returns to the welcome screen.',
    );
    if (confirmed) onReset();
  };

  return (
    <Modal labelledBy={`${uid}-title`} onClose={onClose} size="lg" className="settings-modal">
      <div className="modal-head">
        <div>
          <p className="eyebrow">Preferences &amp; data</p>
          <h2 id={`${uid}-title`} className="modal-title">
            Your study <em>rhythm.</em>
          </h2>
        </div>
        <ModalCloseButton label="Close settings" onClose={onClose} />
      </div>

      <form className="modal-form" onSubmit={handleSubmit} noValidate>
        <div className="modal-body settings-body">
          {/* ---------- Your details ---------- */}
          <section className="settings-section" aria-labelledby={`${uid}-details`}>
            <div className="settings-section-head">
              <span className="settings-section-icon" aria-hidden="true">
                <UserRound size={17} />
              </span>
              <div>
                <h3 id={`${uid}-details`} className="settings-section-title">
                  Your details
                </h3>
                <p className="settings-section-sub">Used for greetings and labels in your plan.</p>
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-name`}>
                  Your name
                </label>
                <input
                  id={`${uid}-name`}
                  className="text-input"
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Revant"
                  autoComplete="off"
                  maxLength={40}
                  data-autofocus
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-exam-label`}>
                  Exam label
                </label>
                <input
                  id={`${uid}-exam-label`}
                  className="text-input"
                  type="text"
                  value={examLabel}
                  onChange={(event) => setExamLabel(event.target.value)}
                  placeholder="e.g. End-semester exams"
                  autoComplete="off"
                  maxLength={48}
                />
              </div>
            </div>
          </section>

          {/* ---------- Your study rhythm ---------- */}
          <section className="settings-section" aria-labelledby={`${uid}-rhythm`}>
            <div className="settings-section-head">
              <span className="settings-section-icon" aria-hidden="true">
                <SlidersHorizontal size={17} />
              </span>
              <div>
                <h3 id={`${uid}-rhythm`} className="settings-section-title">
                  Your study rhythm
                </h3>
                <p className="settings-section-sub">
                  How much time you can give on a study day, and when it starts.
                </p>
              </div>
            </div>

            <div className="field">
              <div className="field-label-row">
                <label className="field-label" htmlFor={`${uid}-minutes`}>
                  Daily study time
                </label>
                <span className="minutes-badge">{dailyMinutes} min / day</span>
              </div>
              <input
                id={`${uid}-minutes`}
                className="range-input"
                type="range"
                min={30}
                max={240}
                step={15}
                value={dailyMinutes}
                onChange={(event) => setDailyMinutes(Number(event.target.value))}
                aria-valuetext={`${dailyMinutes} minutes per day`}
              />
              <div className="range-scale" aria-hidden="true">
                <span>30 min</span>
                <span>1 hr 30</span>
                <span>2 hr 30</span>
                <span>4 hr</span>
              </div>
              <p className="field-hint">
                At {ENERGY_LABELS[energy]} energy that&rsquo;s{' '}
                <strong>
                  {noStudyDays ? 0 : blockCount} &times; {blockDuration} min
                </strong>{' '}
                {blockCount === 1 ? 'block' : 'blocks'} on each study day ({ENERGY_HINTS[energy].toLowerCase()}).
              </p>
            </div>

            <div className="field-row">
              <div className="field">
                <label className="field-label" htmlFor={`${uid}-start`}>
                  Preferred start time
                </label>
                <input
                  id={`${uid}-start`}
                  className="text-input"
                  type="time"
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                />
                <p className="field-hint">
                  {TIME_RE.test(startTime) && timeStringToMinutes(startTime) >= 0
                    ? `First sitting begins around ${formatTime(timeStringToMinutes(startTime))}.`
                    : 'Pick a start time for your first sitting.'}
                </p>
              </div>

              <div className="field">
                <span className="field-label" id={`${uid}-days-label`}>
                  Study days
                </span>
                <div
                  className="day-chips"
                  role="group"
                  aria-labelledby={`${uid}-days-label`}
                >
                  {STUDY_DAY_OPTIONS.map((day) => {
                    const active = studyDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        className={cx('day-chip', active && 'is-active')}
                        aria-pressed={active}
                        aria-label={day.long}
                        onClick={() => toggleDay(day.value)}
                      >
                        {day.short}
                      </button>
                    );
                  })}
                </div>
                {noStudyDays ? (
                  <p className="field-error" role="alert">
                    Pick at least one study day.
                  </p>
                ) : (
                  <p className="field-hint">
                    <CalendarDays size={13} aria-hidden="true" />
                    {studyDays.length} {studyDays.length === 1 ? 'day' : 'days'} a week for sittings.
                  </p>
                )}
              </div>
            </div>

            <div className="energy-legend" aria-label="How energy changes a block">
              <span className="energy-legend-title">How energy changes a block</span>
              <div className="energy-legend-grid">
                {(['light', 'medium', 'deep'] as const).map((level) => {
                  const Icon = level === 'light' ? Leaf : level === 'deep' ? Zap : Coffee;
                  return (
                    <div
                      key={level}
                      className={cx('energy-legend-item', energy === level && 'is-current')}
                    >
                      <span className="energy-legend-name">
                        <Icon size={14} aria-hidden="true" />
                        {ENERGY_LABELS[level]}
                      </span>
                      <span className="energy-legend-block">
                        {SESSION_DURATIONS[level]}m block
                      </span>
                      <small>
                        {Math.round(ENERGY_FACTORS[level] * 100)}% of your daily minutes
                      </small>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* ---------- Your data ---------- */}
          <section className="settings-section" aria-labelledby={`${uid}-data`}>
            <div className="settings-section-head">
              <span className="settings-section-icon" aria-hidden="true">
                <DatabaseBackup size={17} />
              </span>
              <div>
                <h3 id={`${uid}-data`} className="settings-section-title">
                  Your data
                </h3>
                <p className="settings-section-sub">
                  Everything is stored in this browser only. Export a backup before clearing browser
                  data.
                </p>
              </div>
            </div>

            <div className="data-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={handleExport}>
                <Download size={15} aria-hidden="true" />
                Export backup
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={15} aria-hidden="true" />
                Import backup
              </button>
              <input
                ref={fileInputRef}
                id={`${uid}-import`}
                className="sr-only"
                type="file"
                accept=".json,application/json"
                aria-label="Import backup file"
                tabIndex={-1}
                onChange={handleImportFile}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleLoadSample}>
                <RotateCcw size={15} aria-hidden="true" />
                Load sample plan
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-danger-ghost"
                onClick={handleReset}
              >
                Reset everything
              </button>
            </div>

            {importError && (
              <p className="data-alert" role="alert">
                {importError}
              </p>
            )}
            {dataMessage && !importError && (
              <p className="data-note" role="status">
                {dataMessage}
              </p>
            )}
          </section>
        </div>

        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-terracotta" disabled={noStudyDays}>
            Save &amp; replan
          </button>
        </div>
      </form>
    </Modal>
  );
}
