import { test } from "node:test";
import assert from "node:assert/strict";
import { abstractHead, errorPageTitle, meetingLd } from "../app/lib/site-meta";

// The head of an abstract page: Highwire citation_* tags for Google Scholar and a ScholarlyArticle, from stored fields.
const edition = {
  slug: "fall-2026",
  name: "2026 Fall Meeting",
  year: 2026,
  meetingStartsAt: new Date("2026-10-15T05:00:00Z"),
  meetingEndsAt: new Date("2026-10-17T05:00:00Z"),
  venueName: "Hotel Houston",
  city: "Houston, TX",
};
const abstract = {
  id: "abc",
  title: "Lipopolysaccharide remodeling as an <em>antibiotic</em> resistance mechanism",
  bodyText: `Gram-negative bacteria ${"remodel their outer membrane ".repeat(20)}`,
  topic: "Medical Microbiology",
  authors: [
    { name: "Ella Stanley", affiliationOrdinals: [1] },
    { name: "Jose Núñez", affiliationOrdinals: [1, 2] },
  ],
  affiliations: [
    { ordinal: 1, institution: "Baylor University" },
    { ordinal: 2, institution: "Rice University" },
  ],
};
type Tag = Record<string, unknown>;
const head = (a: Parameters<typeof abstractHead>[2]["abstract"] = abstract) =>
  abstractHead([], "/meetings/fall-2026/abstracts/abc", { edition, abstract: a }) as Tag[];
const named = (tags: Tag[], name: string) =>
  tags.filter((t) => t.name === name).map((t) => t.content);

// A parsed JSON-LD node, read loosely.
// oxlint-disable-next-line typescript/no-explicit-any
type Ld = Record<string, any>;

test("Scholar's tags: title, one author tag each, date, conference, no PDF from another directory", () => {
  const tags = head();
  assert.deepEqual(named(tags, "citation_title"), [
    "Lipopolysaccharide remodeling as an antibiotic resistance mechanism",
  ]);
  assert.deepEqual(named(tags, "citation_author"), ["Ella Stanley", "Jose Núñez"]);
  assert.deepEqual(named(tags, "citation_publication_date"), ["2026/10/15"]);
  assert.deepEqual(named(tags, "citation_conference_title"), ["2026 Fall Meeting"]);
  assert.deepEqual(named(tags, "citation_abstract_html_url"), [
    "https://txasm.org/meetings/fall-2026/abstracts/abc",
  ]);
  assert.deepEqual(named(tags, "citation_pdf_url"), []);
  assert.ok(!tags.some((t) => t.name === "citation_journal_title" || t.name === "citation_doi"));
});

test("the description is the first author, the meeting, then the abstract's text, and og:type is article", () => {
  const tags = head();
  const description = String(named(tags, "description")[0]);
  assert.match(
    description,
    new RegExp(
      `^Ella Stanley et al\\., ${edition.name}: Gram-negative bacteria remodel their outer membrane`,
    ),
  );
  assert.ok(description.length <= 153);
  assert.ok(tags.some((t) => t.property === "og:type" && t.content === "article"));
});

test("a meeting held online is an online Event with no street or city", () => {
  for (const place of [
    { venueName: "Virtual Meeting", city: null },
    { venueName: null, city: "Virtual" },
  ]) {
    const event = meetingLd(
      { name: "TXASM", full: "Texas Branch" } as never,
      { ...edition, ...place },
      "/registration",
    ) as unknown as Ld;
    assert.equal(event.eventAttendanceMode, "https://schema.org/OnlineEventAttendanceMode");
    assert.equal(event.location["@type"], "VirtualLocation");
    assert.equal(event.location.url, "https://txasm.org/registration");
    assert.doesNotMatch(event.description, /in Virtual/);
  }
  const held = meetingLd({ name: "TXASM", full: "x" } as never, edition, "/x") as unknown as Ld;
  assert.equal(held.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
});

test("a meeting with no place or no start date has no Event, which Google would read as broken", () => {
  const bare = abstractHead([], "/meetings/fall-1991/abstracts/abc", {
    edition: { ...edition, venueName: null, city: null },
    abstract,
  }) as Tag[];
  const ld = bare
    .map((t) => t["script:ld+json"] as Ld | undefined)
    .find((node) => node?.["@type"] === "ScholarlyArticle")!;
  assert.equal(ld.isPartOf, undefined);
});

test("a ScholarlyArticle names its authors, their institutions and the meeting", () => {
  const ld = head()
    .map((t) => t["script:ld+json"] as Ld | undefined)
    .find((node) => node?.["@type"] === "ScholarlyArticle")!;
  assert.equal(ld["@type"], "ScholarlyArticle");
  assert.equal(ld.headline, "Lipopolysaccharide remodeling as an antibiotic resistance mechanism");
  assert.equal(ld.datePublished, "2026-10-15");
  assert.deepEqual(
    ld.author.map((a: Ld) => [a.name, a.affiliation.map((o: Ld) => o.name)]),
    [
      ["Ella Stanley", ["Baylor University"]],
      ["Jose Núñez", ["Baylor University", "Rice University"]],
    ],
  );
  assert.equal(ld.isPartOf["@type"], "Event");
  assert.equal(ld.isPartOf.name, "2026 Fall Meeting");
  // Everything Search Console asks of an Event (12-11: description, image, eventStatus, location.address, endDate).
  for (const field of ["description", "image", "eventStatus", "endDate", "startDate"]) {
    assert.ok(ld.isPartOf[field], field);
  }
  const { addressLocality, addressRegion } = ld.isPartOf.location.address;
  assert.deepEqual([addressLocality, addressRegion], ["Houston", "TX"]);
  assert.match(ld.abstract, /^Gram-negative/);
});

test("without an author there are no citation tags, and without text the description names the meeting", () => {
  const tags = head({ ...abstract, authors: [], bodyText: null });
  assert.ok(!tags.some((t) => String(t.name ?? "").startsWith("citation_")));
  assert.match(String(named(tags, "description")[0]), /Abstract from the 2026 Fall Meeting/);
});

test("a long abstract title is cut at a word in <title>, and Scholar's citation_title keeps it whole", () => {
  const long = `${"Lipopolysaccharide remodeling ".repeat(5)}as a resistance mechanism`;
  const tags = head({ ...abstract, title: long }) as Array<Record<string, unknown>>;
  const title = tags.find((t) => "title" in t)?.title as string;
  const tag = ` (Stanley, ${edition.name.replace(/ Meeting$/, "")})`;
  assert.ok(title.endsWith(`...${tag}`), title);
  assert.ok(long.startsWith(title.slice(0, -3 - tag.length)), title);
  assert.deepEqual(named(tags as Tag[], "citation_title"), [long]);
});

test("the same work shown at two meetings has a title and a description of its own on each", () => {
  const at = (name: string) =>
    abstractHead([], "/meetings/x/abstracts/abc", {
      edition: { ...edition, name },
      abstract,
    }) as Array<Record<string, unknown>>;
  const [a, b] = [at("2025 Spring Meeting"), at("2026 Spring Meeting")];
  const titleOf = (tags: Array<Record<string, unknown>>) => tags.find((t) => "title" in t)?.title;
  assert.notEqual(titleOf(a), titleOf(b));
  assert.notEqual(named(a as Tag[], "description")[0], named(b as Tag[], "description")[0]);
});

test("two posters from one lab at one meeting, alike in their opening words, get titles and descriptions of their own", () => {
  const opening = "Isolation and Characterization of the Novel Actinobacteriophage";
  const shared = `Bacterial resistance to antibiotics ${"is a growing problem worldwide ".repeat(8)}`;
  const poster = (title: string, name: string) =>
    head({
      ...abstract,
      title: `${opening} ${title}`,
      bodyText: shared,
      authors: [{ name, affiliationOrdinals: [1] }],
    });
  const [a, b] = [
    poster("Ardent and the Annotation of Pell", "Mia Corva"),
    poster("Bryce and the Annotation of Pell", "Noah Delmar"),
  ];
  const titleOf = (tags: Tag[]) => tags.find((t) => "title" in t)?.title as string;
  assert.match(titleOf(a), /\(Corva, 2026 Fall\)$/);
  assert.notEqual(titleOf(a), titleOf(b));
  assert.match(String(named(a, "description")[0]), /^Mia Corva, 2026 Fall Meeting: Bacterial/);
  assert.notEqual(named(a, "description")[0], named(b, "description")[0]);
  const long = abstractHead([], "/meetings/x/abstracts/abc", {
    edition: {
      ...edition,
      name: "2026 Fall Meeting of the Texas Branch and the Southwest Section",
    },
    abstract: {
      ...abstract,
      authors: [{ name: "Maximiliana Wolfeschlegel-Steinhausen Corva", affiliationOrdinals: [1] }],
    },
  }) as Tag[];
  const longDescription = String(named(long, "description")[0]);
  assert.match(longDescription, /^Corva, 2026 Fall Meeting of/);
  assert.ok(longDescription.length <= 153, longDescription);
});

test("the second slot of a work on the program points its canonical at the first slot's page", () => {
  const canonicalOf = (canonicalId?: string) =>
    (
      abstractHead([], "/meetings/fall-2026/abstracts/abc", {
        edition,
        abstract,
        canonicalId,
      }) as Tag[]
    ).find((t) => t.tagName === "link" && t.rel === "canonical")?.href;
  assert.equal(canonicalOf("first"), "https://txasm.org/meetings/fall-2026/abstracts/first");
  assert.equal(canonicalOf("abc"), "https://txasm.org/meetings/fall-2026/abstracts/abc");
  assert.equal(canonicalOf(), "https://txasm.org/meetings/fall-2026/abstracts/abc");
});

test("the citation date is the Central calendar day, and the Event gives the start instant itself", () => {
  // 9 pm Central on the 15th is the 16th in UTC: the citation says the 15th, and the Event (the program page's own,
  // shared) gives the instant itself, which is the 15th in Central.
  const evening = { ...edition, meetingStartsAt: new Date("2026-10-16T02:00:00Z") };
  const tags = abstractHead([], "/meetings/fall-2026/abstracts/abc", {
    edition: evening,
    abstract,
  }) as Tag[];
  assert.deepEqual(named(tags, "citation_publication_date"), ["2026/10/15"]);
  const ld = tags
    .map((t) => t["script:ld+json"] as Ld | undefined)
    .find((node) => node?.["@type"] === "ScholarlyArticle")!;
  assert.equal(ld.datePublished, "2026-10-15");
  assert.equal(ld.isPartOf.startDate, "2026-10-16T02:00:00.000Z");
});

test("an error page's title ends with the short name, as every other page's does", () => {
  const settings = { shortName: "TXASM", orgName: "Texas Branch ASM", orgFullName: "Texas Branch" };
  const notFound = new Response("Not found", { status: 404 });
  assert.equal(errorPageTitle(notFound, settings), "Page not found | TXASM");
  assert.equal(errorPageTitle(notFound, {}), "Page not found");
});
