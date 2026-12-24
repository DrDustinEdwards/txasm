/** With one affiliation there is nothing to choose: every author needs an institution, so one with none is ticked for
 * it, and the form never refuses a submit for a box the person could only tick one way. */
export function tickOnlyAffiliation<A extends { affiliationOrdinals: number[] }>(
  authors: A[],
  affiliationCount: number,
): A[] {
  if (affiliationCount !== 1) return authors;
  return authors.map((a) =>
    a.affiliationOrdinals.length > 0 ? a : { ...a, affiliationOrdinals: [1] },
  );
}
