import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { StudentQuestion } from '../../types';

interface Props {
  open: boolean;
  question: StudentQuestion | null;
  onAnswer: (selectedAnswer: string, timeToAnswer: number) => void;
  onTimeout: () => void;
}

const WINDOW_SECONDS = 45;

export default function TimedQuestionModal({ open, question, onAnswer, onTimeout }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState('');
  const [remaining, setRemaining] = useState(WINDOW_SECONDS);
  const timerRef = useRef<number>(0);
  const startedAtRef = useRef<number>(0);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open || !question) return;
    setSelected('');
    setRemaining(WINDOW_SECONDS);
    startedAtRef.current = Date.now();

    const tick = () => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      const left = Math.max(0, WINDOW_SECONDS - elapsed);
      setRemaining(left);
      if (left <= 0) {
        window.clearInterval(timerRef.current);
        onTimeout();
      }
    };

    timerRef.current = window.setInterval(tick, 250);
    return () => window.clearInterval(timerRef.current);
  }, [open, question, onTimeout]);

  const handleSubmit = () => {
    if (!selected) return;
    window.clearInterval(timerRef.current);
    const timeToAnswer = Math.min(WINDOW_SECONDS, Math.floor((Date.now() - startedAtRef.current) / 1000));
    onAnswer(selected, timeToAnswer);
  };

  if (!question) return null;

  return (
    <dialog ref={dialogRef} className="tq-dialog" role="alertdialog" aria-modal="true" aria-labelledby="tq-title">
      <div className="tq-timer" aria-live="polite">
        <span className={`tq-timer-bar${remaining <= 10 ? ' is-critical' : ''}`} style={{ width: `${(remaining / WINDOW_SECONDS) * 100}%` }} />
        <span className="tq-timer-text">{remaining}s</span>
      </div>

      <div className="tq-body">
        <h3 id="tq-title" className="tq-question-text">{question.questionText}</h3>
        <fieldset className="tq-choices" role="radiogroup" aria-label="Answer choices">
          {question.choices.map((choice) => (
            <label key={choice} className="tq-choice">
              <input
                type="radio"
                name="tq-answer"
                value={choice}
                checked={selected === choice}
                onChange={() => setSelected(choice)}
              />
              <span className="tq-choice-radio" />
              <span className="tq-choice-label">{choice}</span>
            </label>
          ))}
        </fieldset>
      </div>

      <footer className="tq-footer">
        <button
          className="button button-primary"
          type="button"
          disabled={!selected}
          onClick={handleSubmit}
        >
          Save answer
        </button>
      </footer>
    </dialog>
  );
}
