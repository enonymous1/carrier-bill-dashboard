// Styled confirmation modal, carrier-agnostic: reusable by any
// future provider dashboard sharing this shell.

import { $, esc } from "./dom.mjs";

// Styled confirmation modal (AdminLTE/Bootstrap pattern in own
// CSS): header + close, body, footer Cancel/confirm. Resolves
// true only on the confirm button; Esc/backdrop/X/Cancel = false.
export function confirmDialog({ title, paragraphs, confirmLabel, danger }) {
  const dialog = $("confirm-dialog");
  $("confirm-title").textContent = title;
  $("confirm-body").innerHTML = paragraphs.map((text) => `<p>${esc(text)}</p>`).join("");
  const ok = $("confirm-ok");
  ok.textContent = confirmLabel;
  ok.classList.toggle("button-danger", Boolean(danger));
  return new Promise((resolve) => {
    const done = (value) => {
      ok.removeEventListener("click", onOk);
      $("confirm-cancel").removeEventListener("click", onCancel);
      $("confirm-close").removeEventListener("click", onCancel);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("click", onBackdrop);
      if (dialog.open) dialog.close();
      resolve(value);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    const onBackdrop = (event) => { if (event.target === dialog) done(false); };
    ok.addEventListener("click", onOk);
    $("confirm-cancel").addEventListener("click", onCancel);
    $("confirm-close").addEventListener("click", onCancel);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("click", onBackdrop);
    dialog.showModal();
    // Danger dialogs focus Cancel so a reflexive Enter/Space
    // cannot blow through a destructive confirmation.
    (danger ? $("confirm-cancel") : ok).focus();
  });
}
