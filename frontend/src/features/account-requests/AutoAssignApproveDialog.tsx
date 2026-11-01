import { useEffect, useRef, useState } from 'react';

import { api, ApiError } from '../../services/api/client';
import { Icon } from '../../components/ui/Icons';
import type { AccountRequestAutoAssignPreview } from '../../types';

interface AutoAssignApproveDialogProps {
  requestId: string;
  preview: AccountRequestAutoAssignPreview;
  show: (message: string, tone?: 'success' | 'error') => void;
  onClose: () => void;
  onApproved: () => void;
}

/**
 * Confirmation step shown before approving an account request: lists the
 * learning paths that auto-assignment will hand to the new learner, each with
 * its courses, and lets the admin untick paths they want to skip.
 */
export default function AutoAssignApproveDialog({
  requestId,
  preview,
  show,
  onClose,
  onApproved,
}: AutoAssignApproveDialogProps) {
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const togglePath = (pathId: string) => {
    setUnchecked((current) => {
      const next = new Set(current);
      if (next.has(pathId)) next.delete(pathId);
      else next.add(pathId);
      return next;
    });
  };

  const submit = async () => {
    setSubmitting(true);
    try {
      const selected = preview.paths
        .filter((path) => !unchecked.has(path.pathId))
        .map((path) => path.pathId);
      const result = await api.approveAccountRequest(requestId, selected);
      const assigned = result.autoAssignedPaths ?? [];
      show(
        assigned.length > 0
          ? `تمت الموافقة على حساب \u2068${preview.requestName}\u2069، وتم إسناد ${assigned.length} ${
              assigned.length === 1 ? 'مسار تعلّم واحد' : 'مسارات تعلّم'
            } إليه.`
          : `تمت الموافقة على حساب \u2068${preview.requestName}\u2069.`,
        'success',
      );
      onApproved();
      dialogRef.current?.close();
    } catch (err) {
      show(err instanceof ApiError ? err.message : 'تعذّرت الموافقة على الطلب.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCount = preview.paths.length - unchecked.size;

  return (
    <dialog ref={dialogRef} className="request-dialog aa-dialog" onClose={onClose}>
      <div className="dialog-header">
        <div className="dialog-mark">
          <Icon name="path" />
        </div>
        <button type="button" className="icon-button" aria-label="إغلاق" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="dialog-content">
        <div className="dialog-eyebrow">الإسناد التلقائي</div>
        <h2>المسارات التي ستُسنَد تلقائيًا</h2>
        <p className="dialog-intro">
          عند الموافقة سيتم إسناد هذه المسارات إلى <bdi dir="auto">{preview.requestName}</bdi>.
          أزل تحديد أي مسار لا تريد إسناده الآن.
        </p>
        <div className="aa-path-list">
          {preview.paths.map((path) => {
            const checked = !unchecked.has(path.pathId);
            return (
              <label
                key={path.pathId}
                className={`aa-path-row${checked ? '' : ' is-unchecked'}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => togglePath(path.pathId)}
                />
                <span className="aa-path-copy">
                  <strong dir="auto">{path.name}</strong>
                  <ul className="aa-path-courses">
                    {path.courses.map((course) => (
                      <li key={course.id}>
                        <Icon name="book" />
                        <span dir="auto">{course.title}</span>
                      </li>
                    ))}
                  </ul>
                </span>
              </label>
            );
          })}
        </div>
        <p className="dialog-note">
          <Icon name="shield" />
          {selectedCount === 0
            ? 'لن يُسنَد أي مسار تعلّم لهذا الحساب.'
            : `سيتم إسناد ${selectedCount} ${
                selectedCount === 1 ? 'مسار تعلّم' : 'مسارات تعلّم'
              }، مع إشعار فوري للمتدرّب.`}
        </p>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button button-outline" onClick={onClose}>
          إلغاء
        </button>
        <button
          type="button"
          className="button button-accept"
          disabled={submitting}
          onClick={() => void submit()}
        >
          <Icon name="check" />
          {submitting
            ? 'جارٍ القبول…'
            : selectedCount === 0
              ? 'قبول الحساب بدون إسناد'
              : `قبول الحساب وإسناد ${selectedCount} ${
                  selectedCount === 1 ? 'مسار' : 'مسارات'
                }`}
        </button>
      </div>
    </dialog>
  );
}
