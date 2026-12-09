// How long the site keeps what it prunes. The nightly prune (data-access/retention.ts) and the privacy page
// (routes/privacy.tsx) both read these, so the page always states what the job does.

/** Dietary, access and emergency-contact details are kept this many days after the meeting ends. */
export const SENSITIVE_DAYS_AFTER_MEETING = 90;
/** Contact messages and the log of mail sent are kept this many months. */
export const CONTACT_MESSAGE_MONTHS = 12;
