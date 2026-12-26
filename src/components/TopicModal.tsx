import { useId, useState, type FormEvent } from 'react';
import { CalendarDays, Check } from 'lucide-react';
import type { Confidence, Difficulty, Topic } from '../types';
import { formatLongDate } from '../lib/dates';
import { getRevisitGaps } from '../lib/engine';
import {
  CONFIDENCE_LABELS,
  DIFFICULTY_LABELS,
  Modal,
  ModalCloseButton,
  SUBJECT_SUGGESTIONS,
  cx,
  pluralize,
} from './ui';

interface TopicModalProps {
  mode: 'add' | 'edit';
  initialTopic: Topic | null;
  today: string;
  onSave: (topic: Topic) => void;
  onClose: () => void;
}

interface FieldErrors {
  name?: string;
  subject?: string;
  examDate?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LEVELS: readonly number[] = [1, 2, 3, 4, 5];

export function TopicModal({ mode, initialTopic, today, onSave, onClose }: TopicModalProps) {
  const uid = useId();
  const [name, setName] = useState(initialTopic?.name ?? '');
  const [subject, setSubject] = useState(initialTopic?.subject ?? '');
  const [examDate, setExamDate] = useState(initialTopic?.examDate ?? '');
  const [difficulty, setDifficulty] = useState<Difficulty>(initialTopic?.difficulty ?? 3);
  const [confidence, setConfidence] = useState<Confidence>(initialTopic?.confidence ?? 3);
  const [errors, setErrors] = useState<FieldErrors>({});

  const gaps = getRevisitGaps(difficulty, confidence);
  const isEdit = mode === 'edit' && initialTopic !== null;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: FieldErrors = {};
    const trimmedName = name.trim();
    const trimmedSubject = subject.trim();

    if (!trimmedName) nextErrors.name = 'Give this topic a name.';
    if (!trimmedSubject) nextErrors.subject = 'Add a subject, like DSA or Operating Systems.';
    if (!examDate) {
      nextErrors.examDate = 'Choose the exam date.';
    } else if (!DATE_RE.test(examDate)) {
      nextErrors.examDate = 'Use a valid date.';
    } else if (!isEdit && examDate < today) {
      nextErrors.examDate = "Exam date can't be in the past.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    if (isEdit && initialTopic) {
      onSave({
        ...initialTopic,
        name: trimmedName,
        subject: trimmedSubject,
        examDate,
        difficulty,
        confidence,
      });
    } else {
      onSave({
        id: `topic_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: trimmedName,
        subject: trimmedSubject,
        examDate,
        difficulty,
        confidence,
        createdAt: new Date().toISOString(),
      });
    }
  };

  return (
    <Modal labelledBy={`${uid}-title`} onClose={onClose} size="md">
      <div className="modal-head">
        <div>
          <p className="eyebrow">{isEdit ? 'Edit topic' : 'New topic'}</p>
          <h2 id={`${uid}-title`} className="modal-title">
            {isEdit ? (
              <>
                Tune this <em>topic.</em>
              </>
            ) : (
              <>
                What are you <em>studying?</em>
              </>
            )}
          </h2>
        </div>
        <ModalCloseButton label="Close topic dialog" onClose={onClose} />
      </div>

      <form className="modal-form" onSubmit={handleSubmit} noValidate>
        <div className="modal-body">
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-name`}>
              Topic name
            </label>
            <input
              id={`${uid}-name`}
              className={cx('text-input', errors.name && 'has-error')}
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }));
              }}
              placeholder="e.g. Page replacement algorithms"
              autoComplete="off"
              maxLength={80}
              data-autofocus
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? `${uid}-name-error` : undefined}
            />
            {errors.name && (
              <p id={`${uid}-name-error`} className="field-error" role="alert">
                {errors.name}
              </p>
            )}
          </div>

          <div className="field-row">
            <div className="field">
              <label className="field-label" htmlFor={`${uid}-subject`}>
                Subject
              </label>
              <input
                id={`${uid}-subject`}
                className={cx('text-input', errors.subject && 'has-error')}
                type="text"
                value={subject}
                onChange={(event) => {
                  setSubject(event.target.value);
                  if (errors.subject) setErrors((prev) => ({ ...prev, subject: undefined }));
                }}
                placeholder="e.g. Operating Systems"
                list={`${uid}-subjects`}
                autoComplete="off"
                maxLength={48}
                aria-invalid={errors.subject ? true : undefined}
                aria-describedby={errors.subject ? `${uid}-subject-error` : undefined}
              />
              <datalist id={`${uid}-subjects`}>
                {SUBJECT_SUGGESTIONS.map((suggestion) => (
                  <option key={suggestion} value={suggestion} />
                ))}
              </datalist>
              {errors.subject && (
                <p id={`${uid}-subject-error`} className="field-error" role="alert">
                  {errors.subject}
                </p>
              )}
            </div>

            <div className="field">
              <label className="field-label" htmlFor={`${uid}-exam`}>
                Exam date
              </label>
              <input
                id={`${uid}-exam`}
                className={cx('text-input', errors.examDate && 'has-error')}
                type="date"
                value={examDate}
                min={isEdit ? undefined : today}
                onChange={(event) => {
                  setExamDate(event.target.value);
                  if (errors.examDate) setErrors((prev) => ({ ...prev, examDate: undefined }));
                }}
                aria-invalid={errors.examDate ? true : undefined}
                aria-describedby={
                  errors.examDate ? `${uid}-exam-error` : `${uid}-exam-hint`
                }
              />
              {errors.examDate ? (
                <p id={`${uid}-exam-error`} className="field-error" role="alert">
                  {errors.examDate}
                </p>
              ) : (
                <p id={`${uid}-exam-hint`} className="field-hint">
                  {examDate && DATE_RE.test(examDate)
                    ? formatLongDate(examDate)
                    : 'The day you sit the exam.'}
                </p>
              )}
            </div>
          </div>

          <fieldset className="field scale-field">
            <legend className="field-label">How hard is it for you?</legend>
            <div className="scale-options scale-options-5">
              {LEVELS.map((level) => (
                <label
                  key={level}
                  className={cx('scale-option', difficulty === level && 'is-selected')}
                >
                  <input
                    type="radio"
                    name={`${uid}-difficulty`}
                    className="sr-only"
                    value={level}
                    checked={difficulty === level}
                    onChange={() => setDifficulty(level as Difficulty)}
                  />
                  <span className="scale-option-num">{level}</span>
                  <span className="scale-option-word">{DIFFICULTY_LABELS[level - 1]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="field scale-field">
            <legend className="field-label">How confident do you feel today?</legend>
            <div className="scale-options scale-options-5">
              {LEVELS.map((level) => (
                <label
                  key={level}
                  className={cx(
                    'scale-option',
                    'scale-option-forest',
                    confidence === level && 'is-selected',
                  )}
                >
                  <input
                    type="radio"
                    name={`${uid}-confidence`}
                    className="sr-only"
                    value={level}
                    checked={confidence === level}
                    onChange={() => setConfidence(level as Confidence)}
                  />
                  <span className="scale-option-num">{level}</span>
                  <span className="scale-option-word">{CONFIDENCE_LABELS[level - 1]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="rhythm-preview" aria-live="polite">
            <div className="rhythm-preview-icon" aria-hidden="true">
              <CalendarDays size={18} />
            </div>
            <div className="rhythm-preview-body">
              <p className="rhythm-preview-text">
                <strong>Revisit rhythm:</strong> {gaps[0]}, {gaps[1]}, {gaps[2]} days after you
                learn it &mdash; adjusted when you check in.
              </p>
              <ol className="rhythm-preview-track" aria-hidden="true">
                <li>
                  <span className="track-node track-node-learn">
                    <Check size={11} strokeWidth={3} />
                  </span>
                  <small>Learn</small>
                </li>
                {gaps.map((gap, index) => (
                  <li key={index}>
                    <span className="track-gap" />
                    <span className="track-node">+{gap}d</span>
                    <small>Revisit {index + 1}</small>
                  </li>
                ))}
              </ol>
              <p className="rhythm-preview-foot">
                That&rsquo;s {gaps[2]} {pluralize(gaps[2], 'day')} from first learn to final
                revisit. Shaky adds a repair 2 days later; Again adds one the next day.
              </p>
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-terracotta">
            {isEdit ? 'Save changes' : 'Add topic'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
