import type * as schema from "../../db/schema";
import type { AbstractFormat, StudentLevel } from "../vocab";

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
  competitionLevel?: StudentLevel | null;
  competitionFormat?: AbstractFormat | null;
  categoryLine?: string | null;
}

/** The longest topic line an award's certificate prints. */
export const CATEGORY_LINE_MAX = 80;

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
