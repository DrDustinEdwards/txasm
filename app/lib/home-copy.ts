/**
 * The home text is stored (a page called "home", written in Carrel). Its first draft ended with "Details for the next
 * meeting are on the way", which is wrong beside a "Next meeting" card. That sentence is left out whenever a next
 * meeting exists; the rest of the owner's text is shown as written. Only a paragraph that is that sentence (and, in the
 * first draft, the line after it) is dropped.
 */
export function withoutWaitingLine(html: string, hasNextMeeting: boolean): string {
  if (!hasNextMeeting) return html;
  return html.replace(/<p>\s*Details for the next meeting are on the way\.[^<]*<\/p>\s*/gi, "");
}
