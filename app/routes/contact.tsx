import { useEffect, useMemo, useRef } from "react";
import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Form, Link, data, useActionData, useNavigation, useRouteLoaderData } from "react-router";
import { FormErrors } from "~/components/form-errors";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import type { Route } from "./+types/contact";
import type { loader as rootLoader } from "~/root";
import { pageHead } from "~/lib/site-meta";
import { PRIVATE_PAGE_HEADERS, publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { signInMethods } from "@dustinedwards/site-runtime/sign-in";
import { mountTurnstile } from "@dustinedwards/site-runtime/turnstile";
import { CONTACT_FORM_BYTES, submitContactForm } from "~/lib/contact-form.server";
import { CONTACT_MESSAGE_MAX, CONTACT_NAME_MAX, HONEYPOT } from "~/lib/contact-limits";

// Turnstile's widget is drawn by an effect, so the page hydrates (like the sign-in page) only when its keys are set;
// without them the form is plain HTML and the page sends no React.
export const handle = {
  hydrate: (data: { turnstileSiteKey?: string | null } | undefined) => !!data?.turnstileSiteKey,
};

// The page itself is the same for everyone, so a visit is stored at the edge. What a POST answers (thanks, an error,
// someone's typed text) is private: the action sets PRIVATE_PAGE_HEADERS on it and they win here.
export const headers = ({ actionHeaders }: Route.HeadersArgs) =>
  actionHeaders.has("Cache-Control") ? actionHeaders : publicPageHeaders();

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/contact",
    name: "Contact",
    description: "How to reach the Texas Branch of the American Society for Microbiology.",
  });
}

export function loader({ context }: Route.LoaderArgs) {
  return { turnstileSiteKey: signInMethods(context.get(cloudflareContext).env).turnstileSiteKey };
}

export async function action({ request, context }: Route.ActionArgs) {
  const { env } = context.get(cloudflareContext);
  const { status, body } = await submitContactForm(
    env,
    request,
    await readForm(request, CONTACT_FORM_BYTES),
  );
  return data(body, { status, headers: PRIVATE_PAGE_HEADERS });
}

export default function Contact({ loaderData }: Route.ComponentProps) {
  const actionData = useActionData<typeof action>();
  const posted = useActionStatus(actionData);
  const submitting = useNavigation().state === "submitting";
  const sent = actionData && "sent" in actionData;
  const shown = useMemo(
    () => (sent ? { ok: true, message: "Thank you. Your message was received." } : posted),
    [sent, posted],
  );
  const values = actionData && "values" in actionData ? actionData.values : null;
  // Every refused field is marked invalid next to the message that names it, and listed in the summary (a refused send for
  // another reason is not a field).
  const errors = fieldErrorsOf(actionData);
  const error = (id: string) => errorFor(errors, id);
  const siteKey = loaderData.turnstileSiteKey;
  const turnstileRef = useRef<HTMLDivElement>(null);
  // A token is good for one check, so after a refused send the widget is drawn again for a fresh one.
  useEffect(() => {
    if (!siteKey || sent || !turnstileRef.current) return;
    return mountTurnstile(turnstileRef.current, siteKey);
  }, [siteKey, sent, actionData]);

  const rootData = useRouteLoaderData<typeof rootLoader>("root");
  const settings = rootData?.settings;
  const contactEmail = settings?.contactEmail ?? null;
  const facebookUrl = settings?.facebookUrl ?? null;

  return (
    <Stack gap={7}>
      <Stack as="header" gap={4}>
        <Title as="h1" size={2}>
          Contact
        </Title>
      </Stack>

      <Stack as="section" aria-labelledby="reach-heading">
        <Title id="reach-heading" size={4}>
          Reach the branch
        </Title>
        <Stack as="dl">
          {contactEmail ? (
            <Stack gap={2}>
              <dt className="cap-label">Email</dt>
              <dd>
                <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
              </dd>
            </Stack>
          ) : null}
          <Stack gap={2}>
            <dt className="cap-label">Officers</dt>
            <dd>
              <Link to="/branch-officers">Email the branch officers</Link>
            </dd>
          </Stack>
          {facebookUrl ? (
            <Stack gap={2}>
              <dt className="cap-label">Facebook group</dt>
              <dd>
                <a href={facebookUrl}>Join the member group</a>
              </dd>
            </Stack>
          ) : null}
        </Stack>
      </Stack>

      <Stack as="section" aria-labelledby="write-heading">
        <Title id="write-heading" size={4}>
          Send a message
        </Title>
        {/* One result region that stays in the page across the post (the form leaves, the region does not), so the
            thanks is announced as text arriving in a live region and focus lands on it. */}
        <FormErrors errors={errors} post={actionData} />
        <FormStatus status={shown} />
        {sent ? null : (
          <Stack as={Form} method="post" noValidate>
            <div className="cap-grid" data-cols="2">
              <div className="cap-field">
                <label htmlFor="contact-name" className="cap-field-label">
                  Name
                </label>
                <input
                  id="contact-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  maxLength={CONTACT_NAME_MAX}
                  required
                  aria-invalid={error("contact-name") ? true : undefined}
                  aria-describedby={error("contact-name") ? "contact-name-error" : undefined}
                  defaultValue={values?.name}
                  className="cap-input"
                />
                <p
                  className="cap-field-error"
                  id="contact-name-error"
                  hidden={!error("contact-name")}
                >
                  {error("contact-name")}
                </p>
              </div>
              <div className="cap-field">
                <label htmlFor="contact-email" className="cap-field-label">
                  Email
                </label>
                <input
                  id="contact-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  aria-invalid={error("contact-email") ? true : undefined}
                  aria-describedby={error("contact-email") ? "contact-email-error" : undefined}
                  defaultValue={values?.email}
                  className="cap-input"
                />
                <p
                  className="cap-field-error"
                  id="contact-email-error"
                  hidden={!error("contact-email")}
                >
                  {error("contact-email")}
                </p>
              </div>
            </div>
            <div className="cap-field">
              <label htmlFor="contact-message" className="cap-field-label">
                Message
              </label>
              <textarea
                id="contact-message"
                name="message"
                rows={6}
                maxLength={CONTACT_MESSAGE_MAX}
                required
                aria-invalid={error("contact-message") ? true : undefined}
                aria-describedby={error("contact-message") ? "contact-message-error" : undefined}
                defaultValue={values?.message}
                className="cap-input"
              />
              <p
                className="cap-field-error"
                id="contact-message-error"
                hidden={!error("contact-message")}
              >
                {error("contact-message")}
              </p>
            </div>
            <div
              aria-hidden="true"
              inert
              style={{
                position: "absolute",
                left: "-10000px",
                width: 1,
                height: 1,
                overflow: "hidden",
              }}
            >
              <label htmlFor="contact-extra">Leave this field empty</label>
              <input
                id="contact-extra"
                name={HONEYPOT}
                type="text"
                tabIndex={-1}
                autoComplete="off"
              />
            </div>
            {siteKey ? <div ref={turnstileRef} /> : null}
            <button type="submit" disabled={submitting} className="cap-btn" data-variant="primary">
              {submitting ? "Sending..." : "Send message"}
            </button>
          </Stack>
        )}
      </Stack>
    </Stack>
  );
}
