import type * as schema from "../../db/schema";

// The shapes the awards data access takes and returns.

export interface AwardInput {
  slug: string;
  name: string;
  namesakeBio?: string | null;
  description?: string | null;
  sortOrder?: number;
  /** Left out, a new award counts as a student award until an admin says otherwise, so its winners get no page by default. */
  forStudents?: boolean;
}

export interface AwardPatch {
  slug?: string;
  name?: string;
  namesakeBio?: string | null;
  description?: string | null;
  sortOrder?: number;
  forStudents?: boolean;
}

export interface AwardRecipientInput {
  awardId: string;
  editionId?: string | null;
  year: string;
  category?: string | null;
  placement?: string | null;
  personName: string;
  institution?: string | null;
  mentor?: string | null;
  sortOrder?: number;
}

export interface AwardRecipientPatch {
  editionId?: string | null;
  year?: string;
  category?: string | null;
  placement?: string | null;
  personName?: string;
  institution?: string | null;
  mentor?: string | null;
  sortOrder?: number;
}

// Free-text term plus optional exact/loose filters for the public awardee
// search. All values are bound as query parameters, never interpolated.
export interface AwardSearchFilters {
  awardSlug?: string;
  year?: string;
  institution?: string;
}

export interface AwardRecipientView {
  id: string;
  year: string;
  category: string | null;
  placement: string | null;
  personName: string;
  institution: string | null;
  mentor: string | null;
  editionId: string | null;
  sortOrder: number;
  /** The slugs of the recipient's and the mentor's profile pages, for those who have one (public pages link them). */
  profile: string | null;
  mentorProfile: string | null;
}

export type AwardWithStats = typeof schema.award.$inferSelect & {
  recipientCount: number;
  firstYear: string | null;
  lastYear: string | null;
};

export interface AwardYearGroup {
  year: string;
  categories: Array<{
    category: string | null;
    recipients: AwardRecipientView[];
  }>;
}

export interface AwardSearchResult extends AwardRecipientView {
  awardSlug: string;
  awardName: string;
}
