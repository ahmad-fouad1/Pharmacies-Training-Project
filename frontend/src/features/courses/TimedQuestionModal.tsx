import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { StudentQuestion } from '../../types';

interface Props {
  open: boolean;
  question: StudentQuestion | null;
  attempt: number;
  busy: boolean;
  onAnswer: (questionId: string, selectedAnswer: string, timeToAnswer: number) => void;
  onTimeout: (questionId: string) => void;
}

const WINDOW_SECONDS = 45;
export const MAX_TIMED_ATTEMPTS = 2;

export default function TimedQuestionModal({ open, question, attempt, busy, onAnswer, onTimeout }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState('');
  const [remaining, setRemaining] = useState(WINDOW_SECONDS);
  const startedAtRef = useRef<number>(0);
  const timerRef = useRef<number>(0);
  const onTimeoutRef = useRef(onTimeout);

  useEffect(() => {
    onTimeoutRef.current = onTimeout;
  }, [onTimeout]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // `attempt` and `busy` are in the dependency list on purpose: a second attempt or a
  // failed write must hand the student a full 45 seconds again.
  useEffect(() => {
    if (!open || !question || busy) return;
    setSelected('');
    setRemaining(WINDOW_SECONDS);
    startedAtRef.current = Date.now();

    let fired = false;
    const tick = () => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      const left = Math.max(0, WINDOW_SECONDS - elapsed);
      setRemaining(left);
      if (left <= 0 && !fired) {
        fired = true;
        window.clearInterval(timerRef.current);
        onTimeoutRef.current(question.id);
      }
    };

    timerRef.current = window.setInterval(tick, 250);
    return () => window.clearInterval(timerRef.current);
  }, [open, question, attempt, busy]);

  const handleSubmit = () => {
    if (!question || !selected || busy) return;
    const timeToAnswer = Math.min(
      WINDOW_SECONDS,
      Math.floor((Date.now() - startedAtRef.current) / 1000),
    );
    onAnswer(question.id, selected, timeToAnswer);
  };

  if (!question) return null;

  return (
    <dialog
      ref={dialogRef}
      className="tq-dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="tq-title"
      // Esc must not dismiss a checkpoint: the 45-second window keeps running
      // against an invisible popup, so the student would lose it silently.
      onCancel={(event) => event.preventDefault()}
    >
      <div className="tq-timer" aria-hidden="true">
        <span className={`tq-timer-bar${remaining <= 10 ? ' is-critical' : ''}`} style={{ width: `${(remaining / WINDOW_SECONDS) * 100}%` }} />
      </div>

      <div className="tq-meta">
        <span className="tq-attempt">المحاولة {attempt} من {MAX_TIMED_ATTEMPTS}</span>
        <span className={`tq-timer-text${remaining <= 10 ? ' is-critical' : ''}`} role="timer">
          متبقٍ {remaining} ثانية
        </span>
      </div>

      <div className="tq-body">
        <h3 id="tq-title" className="tq-question-text" dir="auto">{question.questionText}</h3>
        <fieldset className="tq-choices" role="radiogroup" aria-label="خيارات الإجابة">
          {question.choices.map((choice) => (
            <label key={choice} className="tq-choice">
              <input
                type="radio"
                name="tq-answer"
                value={choice}
                checked={selected === choice}
                disabled={busy}
                onChange={() => setSelected(choice)}
              />
              <span className="tq-choice-radio" />
              <span className="tq-choice-label" dir="auto">{choice}</span>
            </label>
          ))}
        </fieldset>
      </div>

      <footer className="tq-footer">
        <button
          className="button button-primary"
          type="button"
          disabled={!selected || busy}
          onClick={handleSubmit}
        >
          {busy ? 'جارٍ الحفظ…' : 'حفظ الإجابة'}
        </button>
      </footer>
    </dialog>
  );
}
