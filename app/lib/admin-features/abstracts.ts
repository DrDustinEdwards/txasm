import { PUBLIC_PAGES, type FeatureSection } from "./types";

export const ABSTRACT_SECTIONS: FeatureSection[] = [
  {
    id: "abstracts",
    title: "Abstracts, Review, and Decisions",
    intro: "From an author's first draft to the decision email.",
    items: [
      {
        name: "Write an Abstract",
        text: "Authors enter a title, body, topic, level, authors, and affiliations, and prefer oral or poster. They can save a draft, submit, and withdraw.",
        tag: "Signed In",
        to: "/my/abstracts",
        label: "My Abstracts",
      },
      {
        name: "Submission Checks",
        text: "A title, a body within the word limit, a topic, a level, and one author are required. A submitted abstract can be changed until submission closes.",
        tag: "Signed In",
      },
      {
        name: "Co-Authored Abstracts",
        text: "A co-author who signs in with the email on the abstract can read it and see its status and time. Only the person who submitted it can change it.",
        tag: "Signed In",
        to: "/my/abstracts",
        label: "My Abstracts",
      },
      {
        name: "Submit for Someone Else",
        text: "Enter an abstract for an author, also after the deadline. It belongs to the author, who is emailed when it is submitted.",
        tag: "Chairs",
        page: "reviewers",
      },
      {
        name: "Draft Reminders",
        text: "While submission is open, email authors whose abstracts are still drafts. Nobody is emailed twice within 12 hours.",
        tag: "Chairs",
        page: "reviewers",
      },
      {
        name: "Student Awards Entry",
        text: "Undergraduate and graduate students can enter the student award competition when they submit.",
        tag: "Signed In",
      },
      {
        name: "Author Emails",
        text: "Authors are emailed when they submit or withdraw an abstract.",
        tag: "Signed In",
      },
      {
        name: "Add Roles",
        text: "A meeting's chairs set it up: its stage, dates, settings, abstract topics, fees, and roles. Add chairs, reviewers, and judges on its Roles page, by searching for a name or typing an email. The person is emailed, and signs in with that address to use the role.",
        tag: "Admins",
        page: "roles",
      },
      {
        name: "Assign Reviewers",
        text: "Give one abstract to a reviewer, or tick several for one reviewer. An author, the mentor, or a reviewer who declared a conflict cannot be assigned.",
        tag: "Chairs",
        page: "reviewers",
      },
      {
        name: "Assign Reviewers Automatically",
        text: "Choose how many reviewers each abstract gets and the work is spread evenly around every conflict of interest. You can also limit how many one reviewer gets.",
        tag: "Chairs",
        page: "reviewers",
      },
      {
        name: "Review Progress",
        text: "Reviewers shows reviews in against assigned, and a bar for each reviewer, so a chair sees who is behind and whether the work is spread evenly.",
        tag: "Chairs",
        page: "reviewers",
      },
      {
        name: "Write a Review",
        text: "Reviewers recommend accept, revise, or reject, with a shared comment and a confidential comment for chairs. Reviews close on the Reviews due date.",
        tag: "Signed In",
        to: "/review",
        label: "My Reviews",
      },
      {
        name: "Declare a Conflict",
        text: "A reviewer with a conflict of interest can declare it, which removes the assignment.",
        tag: "Signed In",
      },
      {
        name: "Read Reviews",
        text: "Read every review of an abstract, including the confidential comments, under its status, authors, category, and decision, and edit or withdraw the abstract.",
        tag: "Chairs",
        page: "decisions",
      },
      {
        name: "Review Reminders",
        text: "Email reviewers with unfinished reviews. Nobody is emailed twice within 12 hours.",
        tag: "Chairs",
        page: "reviewers",
      },
      {
        name: "Record Decisions",
        text: "Accept as oral or poster, reject, or ask for revision, with a message to the author. Tick several abstracts to accept them at once: a confirmation names each one, and nothing is released or emailed until you release the decisions.",
        tag: "Chairs",
        page: "decisions",
      },
      {
        name: "Release Decisions",
        text: "Decisions stay private until released, and releasing emails each author. A chair's own abstracts are left for another chair or an admin.",
        tag: "Chairs",
        page: "decisions",
      },
      {
        name: "Presenter List",
        text: "See who presents each accepted abstract and who has registered. Email the ones who have not, and once the program is published, email every presenter their day, time, and room.",
        tag: "Chairs",
        page: "presenters",
      },
      {
        name: "Abstract Spreadsheet",
        text: "Download status, level, topic, format, authors, affiliations, and decision from the Abstracts or Decisions page.",
        tag: "Chairs",
        page: "decisions",
      },
      {
        name: "Search Abstracts",
        text: "When a meeting's abstracts are public, anyone can search them by author, title, or topic.",
        tag: "Everyone",
        to: PUBLIC_PAGES.abstracts.path,
        label: PUBLIC_PAGES.abstracts.name,
      },
    ],
  },
];
