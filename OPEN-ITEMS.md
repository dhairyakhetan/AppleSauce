# Open items (website)

## Audit, 22-Dec-2026

Read-only audit of 22-Dec-2026. The owner asked for these to be logged, not fixed yet ("log it to their codebases"). "Checked" means read in the code or seen live; "to confirm" means a reviewer read it and nobody has re-checked. Delete an item in the same commit as its fix.

1. **The contact form says "sent" without sending** (checked). `src/pages/Contact.tsx:81-83` only opens the visitor's email app and then shows the sent message. With no email app set up, the message is lost. It is also addressed to the AquaTerra mailbox. Fix: save the message to a table, then say sent; confirm the address with the owner.
2. **The chat helper's backup models no longer exist** (checked). `api/chat.ts:660-662` lists `gemini-1.5-flash-latest`, `gemini-1.5-pro-latest` and `gemini-pro`. If the first model fails, all three backups fail too. Fix: replace them with current models.
3. **`supabase/config.toml:1` names another project** (checked). It does not match the live project id in `CLAUDE.md`. Fix: correct it, so a command-line push cannot go to the wrong place.
4. **`CONTEXT.md` is out of date** (to confirm). Fix: regenerate or delete.
