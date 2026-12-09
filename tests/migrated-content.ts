// What the migrations load into a fresh database, stated once. A test that reads migrated content takes its expected
// values from here, so a migration that adds a trail meeting or corrects a page changes this file and nothing else.

/** The Trail as migration 0045 loads it (trail_meeting, trail_city). */
export const MIGRATED_TRAIL = {
  meetings: 170,
  cities: 28,
  newest: { year: 2026, season: "spring" },
  oldestYear: 1941,
  austinMeetings: 24,
  notes: 4,
} as const;

/** Text the migrated Registration Information page holds, which a new meeting's draft copy carries over. */
export const MIGRATED_REGISTRATION_TEXT = "Frequently Asked Questions";

/** The deadline line on the migrated award-nominations page. */
export const MIGRATED_NOMINATION_DEADLINE = "Deadline: August 1";
