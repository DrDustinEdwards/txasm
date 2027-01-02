// What a fee is. Safe on both sides of the server boundary. A sponsor level is chosen like a kind but stored as an
// "attendance" fee marked `sponsor` (the database's list of kinds is fixed by its triggers).
export type RegistrationKind = "attendance" | "addon";
export const FEE_TYPES = ["attendance", "addon", "sponsor"] as const;
export type FeeType = (typeof FEE_TYPES)[number];
export const FEE_TYPE_LABELS: Record<FeeType, string> = {
  attendance: "Registration Type",
  addon: "Add-On",
  sponsor: "Sponsor Level",
};
export const feeType = (fee: { kind: RegistrationKind; sponsor?: boolean }): FeeType =>
  fee.sponsor ? "sponsor" : fee.kind;
/** An attendee's registration type: not an add-on and not a sponsor level. */
export const isAttendeeType = (fee: { kind: string; sponsor?: boolean }) =>
  fee.kind === "attendance" && !fee.sponsor;
