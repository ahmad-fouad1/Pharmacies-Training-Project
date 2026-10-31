import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { Icon } from '../../components/ui/Icons';
import { api } from '../../services/api/client';
import QuestionEditorFields, {
  emptyQuestionDraft,
  questionError,
  questionPayload,
  type QuestionDraftValue,
} from './QuestionEditorFields';

interface Props {
  courseId: string;
  open: boolean;
  onClose: () => void;
  /** The question was stored: the caller re-reads its list. */
  onAdded: () => void;
}

/** The creation flow's question window, pointed at an existing course instead of a local queue. */
export default function AddQuestionDialog({ courseId, open, onClose, onAdded }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<QuestionDraftValue>(emptyQuestionDraft);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // A blank window per visit, the same reset the option button performs on creation.
  useEffect(() => {
    if (!open) return;
    setDraft(emptyQuestionDraft());
    setError('');
  }, [open]);

  const save = async () => {
    if (saving) return;
    const problem = questionError(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.createQuestion(courseId, questionPayload(draft));
      onAdded();
      onClose();
    } catch (err) {
      setError(
        err instanceof Error && err.message ? err.message : 'تعذّرت إضافة السؤال.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      className="cco-dialog"
      ref={dialogRef}
      aria-labelledby="codAddQuestionTitle"
      aria-describedby="codAddQuestionDescription"
      onClick={(event) => {
        if (event.target === dialogRef.current && !saving) onClose();
      }}
      onCancel={(event) => {
        if (saving) event.preventDefault();
      }}
      // Esc closes the window without any React state change, so the close event has to
      // report it; otherwise the trigger would think the window is still open.
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      {open && (
        <div className="cco-shell">
          <header className="cco-header">
            <span className="cco-mark cco-mark-question">
              <Icon name="review" />
            </span>
            <div>
              <h2 id="codAddQuestionTitle">إضافة سؤال للكورس</h2>
              <p id="codAddQuestionDescription">
                أنشئ سؤالًا متعدد الخيارات لإضافته إلى الكورس.
              </p>
            </div>
            <button
              className="ccm-close cco-close"
              type="button"
              aria-label="إغلاق هذه النافذة"
              disabled={saving}
              onClick={onClose}
            >
              ×
            </button>
          </header>

          <div className="cco-content">
            <QuestionEditorFields
              idPrefix="codAdd"
              draft={draft}
              error={error}
              disabled={saving}
              onChange={(next) => {
                setError('');
                setDraft(next);
              }}
            />
          </div>

          <footer className="cco-footer">
            <button
              className="ccm-secondary"
              type="button"
              disabled={saving}
              onClick={onClose}
            >
              إلغاء
            </button>
            <button className="ccm-primary" type="button" disabled={saving} onClick={() => void save()}>
              <Icon name="check" />
              <span>{saving ? 'جارٍ الإضافة…' : 'إضافة سؤال'}</span>
            </button>
          </footer>
        </div>
      )}
    </dialog>
  );
}
