-- Spec 113 phase 1b: a processed Hospeda event may carry a readable note of what the linking hook skipped (trashed or archived business,
-- `trial_ended` task without an active assignee or on a No contactar business). Kept apart from process_error, which only means failure.
ALTER TABLE hospeda_events ADD COLUMN process_note text;
