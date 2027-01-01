import { test } from "node:test";
import assert from "node:assert/strict";
import { meetingPages } from "../app/lib/meeting-pages";
import { publicTimeline } from "../app/lib/meeting-timeline";
import { meetingLd, nextMeetingSummary } from "../app/lib/site-meta";

// What the home page and Registration say of a meeting, from its row and its fees alone.
const at = (day: string) => new Date(`${day}T18:00:00Z`);
const edition = {
  name: "2030 Spring Meeting",
  registrationOpensAt: at("2030-01-02"),
  registrationClosesAt: at("2030-03-20"),
  submissionOpensAt: at("2030-01-08"),
  submissionDeadline: at("2030-02-26"),
  reviewDeadline: at("2030-03-01"),
  abstractsPublicAt: at("2030-03-25"),
  meetingStartsAt: at("2030-04-01"),
  meetingEndsAt: at("2030-04-03"),
  venueName: "Hall",
  city: "Waco, TX",
};
const fee = (earlyUntil: Date | null, over: object = {}) => ({
  kind: "attendance",
  active: true,
  earlyAmountCents: earlyUntil ? 1000 : null,
  earlyUntil,
  ...over,
});

test("the public dates carry the early rate's end and none of the organizers' own", () => {
  const rows = publicTimeline(edition, [fee(at("2030-03-11")), fee(null)], at("2030-02-01"));
  assert.deepEqual(
    rows.map((r) => [r.key, r.state]),
    [
      ["abstractsOpen", "past"],
      ["abstractsDue", "next"],
      ["earlyRegistrationEnds", "later"],
      ["registrationCloses", "later"],
      ["meetingStarts", "later"],
      ["meetingEnds", "later"],
    ],
  );
});

test("the early rate's end is the first still ahead, and absent when no fee has one", () => {
  const early = (fees: ReturnType<typeof fee>[], now: string) =>
    publicTimeline(edition, fees, at(now)).find((r) => r.key === "earlyRegistrationEnds")?.at;
  const fees = [fee(at("2030-03-11")), fee(at("2030-03-01"))];
  assert.deepEqual(early(fees, "2030-02-01"), at("2030-03-01"));
  assert.deepEqual(early(fees, "2030-03-05"), at("2030-03-11"));
  assert.deepEqual(early(fees, "2030-03-15"), at("2030-03-11"));
  const none = [
    fee(null),
    fee(at("2030-03-11"), { active: false }),
    fee(at("2030-03-11"), { kind: "addon" }),
  ];
  assert.equal(early(none, "2030-02-01"), undefined);
});

test("the next meeting names the home page, and its Event offers the fees", () => {
  assert.deepEqual(nextMeetingSummary("Branch", edition), {
    name: "2030 Spring Meeting, April 1–3, 2030",
    description: "The 2030 Spring Meeting of the Branch: April 1–3, 2030, Hall, Waco, TX.",
  });
  assert.deepEqual(
    nextMeetingSummary("Branch", {
      ...edition,
      meetingStartsAt: null,
      venueName: null,
      city: null,
    }),
    { name: "2030 Spring Meeting", description: "The 2030 Spring Meeting of the Branch." },
  );
  const labels = { name: "B", full: "Branch" } as never;
  const offers = [{ name: "Student", amountCents: 2500, currency: "usd", full: true }];
  const event = meetingLd(labels, { ...edition, offers }, "/registration") as unknown as {
    offers: Array<Record<string, string>>;
  };
  assert.deepEqual(
    [event.offers[0]?.price, event.offers[0]?.priceCurrency, event.offers[0]?.availability],
    ["25.00", "USD", "https://schema.org/SoldOut"],
  );
  assert.equal(event.offers[0]?.url, "https://txasm.org/registration");
  const closed = meetingLd(labels, { ...edition, offers: [] }, "/registration");
  assert.equal((closed as unknown as { offers?: unknown }).offers, undefined);
});

test("the next meeting's own page is listed as Registration", () => {
  const meeting = { slug: "spring-2030", abstractCount: 0 };
  assert.equal(meetingPages(meeting, [], "spring-2030")[0]?.path, "/registration");
  assert.equal(meetingPages(meeting, [], "fall-2030")[0]?.path, "/meetings/spring-2030");
});
