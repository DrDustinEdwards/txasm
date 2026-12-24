// A meeting's certificates as one printable document, a landscape page each. The wording, the signers and the meeting's
// name come from settings and the records (data-access/certificates.ts); nothing on the page is written here but the
// layout. A signer left blank is left off.

import { escapeHtml } from "@dustinedwards/site-runtime/html";
import type { CertificateSettings, CertificateKind, Recipient } from "./data-access/certificates";
import { fillWording, printPage } from "./print-page";
import { PAPER } from "./paper";
import { AWARD_CERTIFICATE_CSS, awardCertificate } from "./award-certificate-html";

const CSS = `
  .certificate { break-after: page; width: ${PAPER.height}; height: ${PAPER.width}; padding: 0.55in; }
  .certificate:last-child { break-after: auto; }
  .frame { height: 100%; border: 3pt solid var(--brand-blue); outline: 1pt solid var(--brand-blue); outline-offset: -9pt; padding: 0.5in 0.8in; display: flex; flex-direction: column; align-items: center; text-align: center; }
  .rule { width: 2.4in; border-top: 2pt solid var(--brand-red); margin: 0.18in 0; }
  h1 { margin: 0.25in 0 0; font-size: 34pt; font-weight: 600; color: var(--brand-blue); }
  .name { margin: 0.2in 0 0.1in; font-size: 30pt; font-weight: 600; }
  .text { max-width: 7.6in; margin: 0.1in 0 0; font-size: 15pt; line-height: 1.5; white-space: pre-line; }
  .meeting { margin-top: auto; font-family: Inter, Arial, sans-serif; font-size: 11pt; font-weight: 500; color: var(--text-muted); }
  .signers { display: flex; justify-content: center; gap: 1in; margin-top: 0.35in; width: 100%; }
  .signer { min-width: 2.8in; border-top: 1pt solid var(--text); padding-top: 4pt; font-size: 12pt; }
  .signer-title { font-family: Inter, Arial, sans-serif; font-size: 9.5pt; color: var(--text-muted); }
`;

function certificate(
  settings: CertificateSettings,
  kind: CertificateKind,
  recipient: Recipient,
  meeting: string,
): string {
  const heading = settings[`${kind}Heading`];
  const text = settings[`${kind}Text`];
  const signers = [
    [settings.signer1Name, settings.signer1Title],
    [settings.signer2Name, settings.signer2Title],
  ].filter(([name]) => name?.trim());
  return `<section class="certificate"><div class="frame">
  <h1>${fillWording(heading, recipient.values)}</h1>
  <div class="rule"></div>
  <p class="name">${escapeHtml(recipient.name)}</p>
  <p class="text">${fillWording(text, recipient.values)}</p>
  <p class="meeting">${escapeHtml(meeting)}</p>
  ${
    signers.length > 0
      ? `<div class="signers">${signers
          .map(
            ([name, title]) =>
              `<div class="signer">${escapeHtml(name ?? "")}${title?.trim() ? `<div class="signer-title">${escapeHtml(title)}</div>` : ""}</div>`,
          )
          .join("")}</div>`
      : ""
  }
</div></section>`;
}

export function renderCertificates(input: {
  settings: CertificateSettings;
  kind: CertificateKind;
  meeting: string;
  recipients: Recipient[];
  /** The name of the president at the meeting's date, who signs an award certificate when no signer is named. */
  president?: string | null;
}): string {
  return printPage({
    title: `${input.meeting} certificates`,
    landscape: true,
    css: input.kind === "award" ? AWARD_CERTIFICATE_CSS : CSS,
    body: input.recipients
      .map((recipient) =>
        input.kind === "award"
          ? awardCertificate(input.settings, recipient, input.president ?? null)
          : certificate(input.settings, input.kind, recipient, input.meeting),
      )
      .join("\n"),
  });
}
