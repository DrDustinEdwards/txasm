/** With one author and one affiliation there is nothing to choose: the author belongs to it, ticked for them, so the
 * form never refuses a submit for a box the person could only tick one way. Any other shape is left as the person set it. */
export function tickOnlyAffiliation<A extends { affiliationOrdinals: number[] }>(
  authors: A[],
  affiliationCount: number,
): A[] {
  if (authors.length !== 1 || affiliationCount !== 1) return authors;
  const [only] = authors as [A];
  return only.affiliationOrdinals.length > 0 ? authors : [{ ...only, affiliationOrdinals: [1] }];
}
