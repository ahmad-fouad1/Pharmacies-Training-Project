export const QUESTION_MAX = 8;

/** The four editable fields of a multiple-choice checkpoint question. */
export interface QuestionDraftValue {
  questionText: string;
  choices: string[];
  trueAnswer: string;
  checkpoint: string;
}

export const emptyQuestionDraft = (): QuestionDraftValue => ({
  questionText: '',
  choices: ['', ''],
  trueAnswer: '',
  checkpoint: '1',
});

/** Mirrors the checks the create request would fail on, before it is sent. */
export function questionError(item: QuestionDraftValue): string {
  const named = item.choices.map((choice) => choice.trim()).filter(Boolean);
  if (item.questionText.trim().length < 3) {
    return 'السؤال يجب ألا يقل عن 3 أحرف.';
  }
  if (named.length < 2) return 'يجب ألا يقل عدد خيارات الإجابة عن خيارين.';
  if (new Set(named).size !== named.length) {
    return 'يجب أن تكون خيارات الإجابة في السؤال الواحد مختلفة.';
  }
  if (!item.trueAnswer.trim() || !named.includes(item.trueAnswer.trim())) {
    return 'حدّد الإجابة الصحيحة لكل سؤال.';
  }
  const checkpoint = Number(item.checkpoint);
  if (!Number.isInteger(checkpoint) || checkpoint < 1 || checkpoint > 50) {
    return 'نقطة التحقّق يجب أن تكون عددًا صحيحًا من الدقائق بين 1 و 50.';
  }
  return '';
}

/** Turns a finished draft into the body `POST /courses/:courseId/questions` expects. */
export function questionPayload(item: QuestionDraftValue) {
  return {
    questionText: item.questionText.trim(),
    choices: item.choices.map((choice) => choice.trim()).filter(Boolean),
    trueAnswer: item.trueAnswer.trim(),
    checkpoint: Number(item.checkpoint),
    isActive: true,
  };
}

interface Props {
  /** Element ids are prefixed so two windows on one page never share an id. */
  idPrefix: string;
  draft: QuestionDraftValue;
  error: string;
  disabled?: boolean;
  onChange: (next: QuestionDraftValue) => void;
}

export default function QuestionEditorFields({
  idPrefix,
  draft,
  error,
  disabled = false,
  onChange,
}: Props) {
  const patchChoice = (index: number, value: string) => {
    onChange({
      ...draft,
      choices: draft.choices.map((choice, position) => (position === index ? value : choice)),
      // The marked answer follows the text it points at, or it stops
      // matching any choice once that choice is edited.
      trueAnswer: draft.trueAnswer === draft.choices[index] ? value : draft.trueAnswer,
    });
  };

  const addChoice = () => {
    if (draft.choices.length >= QUESTION_MAX) return;
    onChange({ ...draft, choices: [...draft.choices, ''] });
  };

  const removeChoice = (index: number) => {
    if (draft.choices.length <= 2) return;
    const removed = draft.choices[index];
    onChange({
      ...draft,
      choices: draft.choices.filter((_, position) => position !== index),
      trueAnswer: draft.trueAnswer === removed ? '' : draft.trueAnswer,
    });
  };

  return (
    <div className="cco-editor">
      <div>
        <label className="cco-question-label" htmlFor={`${idPrefix}QuestionText`}>
          نص السؤال <span className="ccm-required">*</span>
        </label>
        <textarea
          id={`${idPrefix}QuestionText`}
          className="ccm-textarea"
          dir="auto"
          placeholder="اكتب سؤالًا واضحًا للمتدرّبين…"
          maxLength={200}
          disabled={disabled}
          value={draft.questionText}
          onChange={(event) => onChange({ ...draft, questionText: event.target.value })}
        />
      </div>

      <div>
        <div className="cco-answer-head">
          <label>
            خيارات الإجابة <span className="ccm-unit">(حدّد الإجابة الصحيحة)</span>
          </label>
          <button
            className="ccm-text-action"
            type="button"
            disabled={disabled || draft.choices.length >= QUESTION_MAX}
            onClick={addChoice}
          >
            إضافة خيار
          </button>
        </div>
        <div className="cco-answers">
          {draft.choices.map((choice, position) => {
            const correct = choice.trim() !== '' && draft.trueAnswer === choice.trim();
            return (
              <div className={`cco-answer${correct ? ' is-correct' : ''}`} key={position}>
                <input
                  type="radio"
                  name={`${idPrefix}TrueAnswer`}
                  checked={correct}
                  disabled={disabled}
                  onChange={() => onChange({ ...draft, trueAnswer: choice.trim() })}
                  aria-label={`حدّد الخيار ${position + 1} كالإجابة الصحيحة`}
                />
                <input
                  className="cco-answer-text"
                  type="text"
                  dir="auto"
                  placeholder={`الخيار ${position + 1}`}
                  maxLength={200}
                  disabled={disabled}
                  value={choice}
                  onChange={(event) => patchChoice(position, event.target.value)}
                />
                <button
                  className="cco-answer-remove"
                  type="button"
                  aria-label={`إزالة الخيار ${position + 1}`}
                  disabled={disabled || draft.choices.length <= 2}
                  onClick={() => removeChoice(position)}
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <div className="cco-meta-row">
        <label htmlFor={`${idPrefix}Checkpoint`}>
          نقطة التحقّق <span className="ccm-unit">(بالدقائق من بداية الفيديو، 1–50)</span>
        </label>
        <input
          id={`${idPrefix}Checkpoint`}
          className="ccm-input"
          type="number"
          min={1}
          max={50}
          step={1}
          disabled={disabled}
          value={draft.checkpoint}
          onChange={(event) => onChange({ ...draft, checkpoint: event.target.value })}
        />
      </div>

      <p className="cco-validation" aria-live="polite">
        {error || 'خياران على الأقل؛ حدّد أحدهما كإجابة صحيحة.'}
      </p>
    </div>
  );
}
