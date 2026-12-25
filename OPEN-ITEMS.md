# Open items (website)

## Audit, 22-Dec-2026

Read-only audit of 22-Dec-2026. The owner asked for these to be logged, not fixed yet ("log it to their codebases"). "Checked" means read in the code or seen live; "to confirm" means a reviewer read it and nobody has re-checked. Delete an item in the same commit as its fix.

1. **The contact form has no inbox of its own** (checked). `src/pages/Contact.tsx` only opens the visitor's email app; nothing is saved on our side. A message is no longer lost: it stays on the page and in the tab, and after pressing send the visitor is shown the address, a "Copy my message" button and WhatsApp. The form is also addressed to the AquaTerra mailbox. Still open, the owner's decision: whether to give the form an inbox (save the message to a table), and to confirm the address.
2. **The chat helper's backup models no longer exist** (checked). **Fixed 23-Dec-2026:** `api/chat.ts` now falls back to `gemini-3.5-flash-lite` and `gemini-3.8-flash`, both listed as current stable on Google's models page (checked that day). The first choice, `gemini-2.5-flash-lite`, is still listed.
3. **`supabase/config.toml:1` names another project** (checked). **Fixed 23-Dec-2026:** it now names the live project id from `CLAUDE.md`.
4. **`CONTEXT.md` is out of date** (to confirm). Fix: regenerate or delete.
