import { useState } from "react";
import { Key as KeyRound } from "@phosphor-icons/react";
import { api, msg, sessionChanged } from "../lib/client";
import { Modal, ErrorLine } from "./UI";
export function PasswordControl() {
  const [visible, setVisible] = useState(false),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [success, setSuccess] = useState(false);
  return (
    <>
      <button
        className="staff-link"
        onClick={() => {
          setVisible(true);
          setErr("");
          setSuccess(false);
        }}
      >
        <KeyRound size={13} /> ACCOUNT SECURITY
      </button>
      {visible && (
        <Modal
          title="Account security"
          label="IDENTITY // PASSWORD"
          close={() => setVisible(false)}
        >
          {success ? (
            <>
              <div className="success" role="status">
                Your password has been updated.
              </div>
              <button className="btn" onClick={() => setVisible(false)}>
                Done
              </button>
            </>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setErr("");
                const fields = new FormData(e.currentTarget);
                if (fields.get("new") !== fields.get("confirm")) {
                  setErr("The two passwords do not match.");
                  return;
                }
                setBusy(true);
                try {
                  await api('session','PUT',{currentPassword:String(fields.get('current')),password:String(fields.get('new'))});
                  setSuccess(true);
                  sessionChanged(true);
                } catch (x) {
                  setErr(msg(x));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <p>
                Confirm your current password before changing it. You will be signed out after the update.
              </p>
              <label>Current password<input autoComplete="current-password" type="password" name="current" required maxLength={256}/></label>
              <label>
                New password
                <input
                  autoComplete="new-password"
                  type="password"
                  name="new"
                  required
                  minLength={12}
                  placeholder="At least 12 characters"
                />
              </label>
              <label>
                Confirm new password
                <input
                  autoComplete="new-password"
                  type="password"
                  name="confirm"
                  required
                  minLength={12}
                />
              </label>
              <ErrorLine error={err} />
              <button disabled={busy} className="btn primary">
                {busy ? "Updating…" : "Update password"}
              </button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
