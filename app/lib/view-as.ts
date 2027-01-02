// View As: an admin sees the site as a role on one meeting (view-as.server.ts). Safe on both sides of the server boundary.
export const VIEW_AS_PATH = "/view-as";
export const VIEW_AS_ROLES = ["chair", "reviewer", "judge", "member"] as const;
export type ViewAsRole = (typeof VIEW_AS_ROLES)[number];

export const VIEW_AS_LABELS: Record<ViewAsRole, string> = {
  chair: "Chair",
  reviewer: "Reviewer",
  judge: "Judge",
  member: "Member",
};

export interface ViewAs {
  role: ViewAsRole;
  editionId: string;
}
