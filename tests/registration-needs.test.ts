import { test } from "node:test";
import assert from "node:assert/strict";
import { countAnswers, registrationNeeds } from "../app/lib/registration-needs";

test("answers typed the same way are one group, in the spelling most people used", () => {
  const c = countAnswers([
    "Vegetarian",
    "vegetarian ",
    "Vegetarian.",
    "Vegan",
    "Gluten free",
    "gluten  free",
    "Gluten free",
  ]);
  assert.deepEqual(c.groups, [
    // The same count: alphabetical.
    { answer: "Gluten free", count: 3 },
    { answer: "Vegetarian", count: 3 },
    { answer: "Vegan", count: 1 },
  ]);
  assert.equal(c.answered, 7);
});

test("blank answers are not counted, and 'none' answers are counted apart from needs", () => {
  const c = countAnswers([null, "", "   ", "None", "n/a", "No", "Halal"]);
  assert.deepEqual(c, { answered: 4, none: 3, groups: [{ answer: "Halal", count: 1 }] });
});

test("an answer is never read into: 'no pork' is a need, not a none", () => {
  const c = countAnswers(["No pork", "nothing with peanuts"]);
  assert.equal(c.none, 0);
  assert.equal(c.groups.length, 2);
});

test("only active registrations count, and what they ordered adds up by label", () => {
  const row = (status: string, dietary: string | null, items: [string, number][]) => ({
    status,
    dietary,
    accessNeeds: null,
    items: items.map(([label, quantity]) => ({ label, quantity })),
  });
  const needs = registrationNeeds(
    [
      row("active", "Vegan", [
        ["Presenting Student", 1],
        ["Bunk House", 2],
      ]),
      row("active", null, [["Presenting Student", 1]]),
      row("canceled", "Halal", [["Bunk House", 5]]),
    ],
    true,
  );
  assert.equal(needs.active, 2);
  assert.deepEqual(needs.ordered, [
    { label: "Bunk House", quantity: 2 },
    { label: "Presenting Student", quantity: 2 },
  ]);
  assert.deepEqual(needs.dietary!.groups, [{ answer: "Vegan", count: 1 }]);
});

test("someone who may not read the answers gets the counts of what was ordered and no answers at all", () => {
  const needs = registrationNeeds(
    [
      {
        status: "active",
        dietary: "Vegan",
        accessNeeds: "Ramp",
        items: [{ label: "Faculty", quantity: 1 }],
      },
    ],
    false,
  );
  assert.equal(needs.dietary, null);
  assert.equal(needs.access, null);
  assert.equal(needs.ordered.length, 1);
});
