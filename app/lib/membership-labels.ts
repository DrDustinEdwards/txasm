import type { MembershipKind } from "./vocab";

// Only the Members page and its export read these, so they sit apart from vocab.ts, which public pages share: a label
// added here weighs nothing on registration or sign-in.
export const MEMBERSHIP_KIND_LABELS: Record<MembershipKind, string> = {
  registration: "Registered for a meeting",
  dues: "Paid dues",
  list: "On the branch's membership list",
};
