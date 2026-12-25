// The admin home's list of what needs a person: the counts the data access returned (data-access/attention.ts), each
// with the page that resolves it, worst first. Pure, so a test can read it without a database. The filters are the
// ones the pages already have (?show= on Registrations, Reviewers and Decisions).
import type { HomeAttention } from "./data-access/attention";

export interface AttentionTile {
  id: string;
  count: number;
  label: string;
  /** What is counted and where. */
  detail: string;
  to: string;
  tone: "crit" | "warn" | "info";
}

type Extras = {
  /** Names the matching left for a person to decide; null when the person may not open that page. */
  namesToReview: number | null;
};

const PAGE = (id: string, path: string) => `/admin/editions/${id}${path}`;

export function attentionTiles(home: HomeAttention, extras: Extras): AttentionTile[] {
  const tiles: AttentionTile[] = [];
  const kinds: Array<{
    key: "reviewsOverdue" | "refundsDue" | "balanceDue" | "noReviewer" | "undecided" | "freedSlots";
    label: string;
    noun: string;
    path: string;
    tone: AttentionTile["tone"];
  }> = [
    {
      key: "reviewsOverdue",
      label: "Reviews Overdue",
      noun: "Reviews",
      path: "/review?show=waiting",
      tone: "crit",
    },
    {
      key: "refundsDue",
      label: "Refunds Due",
      noun: "Registrations",
      path: "/registrations?show=refund",
      tone: "warn",
    },
    {
      key: "balanceDue",
      label: "Balance Due",
      noun: "Registrations",
      path: "/registrations?show=unpaid",
      tone: "warn",
    },
    {
      key: "noReviewer",
      label: "No Reviewer",
      noun: "Abstracts",
      path: "/review?show=none",
      tone: "warn",
    },
    {
      key: "undecided",
      label: "Decisions Waiting",
      noun: "Abstracts",
      path: "/decisions?show=undecided",
      tone: "warn",
    },
    {
      key: "freedSlots",
      label: "Program Slots Freed",
      noun: "Presentations no longer accepted",
      path: "/program",
      tone: "warn",
    },
  ];
  for (const kind of kinds) {
    for (const meeting of home.meetings) {
      const count = meeting[kind.key];
      if (count > 0) {
        tiles.push({
          id: `${kind.key}:${meeting.editionId}`,
          count,
          label: kind.label,
          detail: `${kind.noun} in ${meeting.editionName}`,
          to: PAGE(meeting.editionId, kind.path),
          tone: kind.tone,
        });
      }
    }
  }
  if (home.messagesWaiting) {
    tiles.push({
      id: "messages",
      count: home.messagesWaiting,
      label: "Messages Waiting",
      detail: "From the contact form",
      to: "/admin/messages?show=waiting",
      tone: "info",
    });
  }
  if (extras.namesToReview) {
    tiles.push({
      id: "names",
      count: extras.namesToReview,
      label: "Unlinked Names",
      detail: "Not yet matched to a person",
      to: "/admin/people/review",
      tone: "info",
    });
  }
  return tiles;
}
