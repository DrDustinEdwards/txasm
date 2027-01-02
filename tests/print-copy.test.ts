import { test } from "node:test";
import assert from "node:assert/strict";
import { renderArrangedBook } from "../app/lib/book";
import { renderProgramBook } from "../app/lib/program-book";

// What the printed documents say: headings in Title Case, the vocabulary's own words for an oral or a poster, and no
// instructions to the chair inside a file that is handed out.
const edition = {
  name: "2027 Spring Meeting",
  season: "spring",
  year: 2027,
  meetingStartsAt: null,
  meetingEndsAt: null,
} as const;
const entry = {
  code: "P1",
  title: "A title",
  background: null,
  methods: null,
  results: null,
  conclusions: null,
  bodyText: "Text.",
  authors: [],
  affiliations: [],
};

test("a book's headings are Title Case and an oral or a poster takes the vocabulary's word", () => {
  const html = renderArrangedBook({
    edition,
    status: "published",
    sections: [
      {
        id: "s1",
        title: "Posters",
        codeRange: null,
        entries: [
          { ...entry, presentationType: "poster" },
          { ...entry, code: "O1", presentationType: "oral" },
        ],
      },
    ],
    authorIndex: [{ name: "Ana Quill", codes: ["P1"] }],
    entryCount: 2,
  } as never);
  assert.match(html, />Author Index</);
  // The branch's mark closes the book, after the index, and is not on the cover.
  assert.ok(html.indexOf('class="closing-mark"') > html.indexOf(">Author Index<"));
  assert.doesNotMatch(html.slice(0, html.indexOf("</section>")), /M158\.448,356\.619/);
  assert.doesNotMatch(html, /Author index/);
  assert.match(html, /class="presentation">Poster</);
  assert.match(html, /class="presentation">Oral</);
});

test("a book or a program with nothing in it says so and gives the chair no instructions", () => {
  const book = renderArrangedBook({
    edition,
    status: "draft",
    sections: [],
    authorIndex: [],
    entryCount: 0,
  } as never);
  assert.match(book, /No abstracts are included in this book yet\./);
  assert.doesNotMatch(book, /Generate from accepted abstracts/);
  const program = renderProgramBook({
    meeting: {
      name: "2027 Spring Meeting",
      meetingStartsAt: null,
      meetingEndsAt: null,
      venueName: null,
      city: null,
      orgName: "Texas Branch ASM",
      orgFullName: "Texas Branch of the American Society for Microbiology",
      shortName: "TXASM",
    },
    days: [],
    speakers: [],
    sponsors: [],
  });
  assert.match(program, /The schedule has no sessions yet\./);
  assert.doesNotMatch(program, /Build the program/);
});

test("an affiliation prints its state with its city", () => {
  const html = renderArrangedBook({
    edition,
    status: "published",
    sections: [
      {
        id: "s1",
        title: "Posters",
        codeRange: null,
        entries: [
          {
            ...entry,
            presentationType: "poster",
            affiliations: [
              {
                ordinal: 1,
                department: "Biology",
                institution: "Sample University",
                city: "Stephenville",
                region: "TX",
                country: "USA",
              },
            ],
          },
        ],
      },
    ],
    authorIndex: [],
    entryCount: 1,
  } as never);
  assert.match(html, /Biology, Sample University, Stephenville, TX, USA/);
});
