import { useId, useState } from 'react';
import {
  LOCAL_BAN_REASON_MAX, CANCEL_TEXT, SAVING_TEXT, sheetCopy, nameOf, linkedOf,
} from '../../utils/localBanTools';

/**
 * The reason + confirm sheet of the .online admin dashboard's emergency tools
 * (2026-12-11, player discipline step 9, P9-SPEC.md section 6; OWNER DEFAULT
 * 2026-12-14: the main-record mirror is a note only). Staff only.
 *
 * Rendered INSIDE the user drawer (the staff Rename form pattern), never a
 * portal. Modes: ban, ip_ban, unban, kick (optional reason), mirror ("Add to
 * main record"). The sheet sends nothing itself: its confirm calls
 * `onConfirm(reason)` and AdminDashboard sends the ONE request
 * (`localBanPayload`), shows the answer and closes the sheet on a success.
 *
 * Props: mode, user (the adminStats row), pending (a request is in flight:
 * the confirm says "Saving..." and waits for the answer or 8 s), error (the
 * sentence to show: a refusal, a missing reason, no answer), onCancel,
 * onConfirm. Esc and Cancel close it (not while waiting). The parent keys it
 * by mode + player so the reason box starts empty for each sheet.
 * Navy / blue with gold #ffd24a (AdminDashboard.css); never red.
 */
export default function LocalBanSheet({ mode, user, pending, error, onCancel, onConfirm }) {
  const id = useId();
  const [reason, setReason] = useState('');
  const copy = sheetCopy(mode, { name: nameOf(user), linked: linkedOf(user) });
  if (!copy) return null;

  const busy = !!pending;
  const missingReason = copy.reasonRequired && reason.trim() === '';
  const canConfirm = !busy && !missingReason;
  const cancel = () => { if (!busy && typeof onCancel === 'function') onCancel(); };
  const confirm = () => { if (canConfirm && typeof onConfirm === 'function') onConfirm(reason); };
  const onKeyDown = (e) => {
    // Keys typed in the sheet stay in it (the dashboard sits over the lobby).
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); cancel(); }
  };

  return (
    <div
      className="admin-local-ban-sheet"
      role="group"
      aria-labelledby={`${id}-title`}
      data-mode={mode}
      onKeyDown={onKeyDown}
    >
      <div id={`${id}-title`} className="admin-local-ban-title">{copy.title}</div>
      <p className="admin-local-ban-body">{copy.body}</p>
      <label className="admin-local-ban-label" htmlFor={`${id}-reason`}>{copy.reasonLabel}</label>
      <textarea
        id={`${id}-reason`}
        className="admin-local-ban-reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={LOCAL_BAN_REASON_MAX}
        rows={3}
        disabled={busy}
        autoFocus
      />
      <div className="admin-local-ban-count">{reason.length} / {LOCAL_BAN_REASON_MAX}</div>
      {error ? <div className="admin-local-ban-error" role="alert">{error}</div> : null}
      <div className="admin-local-ban-actions">
        <button type="button" className="admin-local-ban-cancel" onClick={cancel} disabled={busy}>
          {CANCEL_TEXT}
        </button>
        <button type="button" className="admin-local-ban-confirm" onClick={confirm} disabled={!canConfirm} aria-busy={busy}>
          {busy ? SAVING_TEXT : copy.confirm}
        </button>
      </div>
    </div>
  );
}
