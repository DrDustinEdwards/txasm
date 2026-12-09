import { useEffect, useMemo, useRef } from "react";
import { Title } from "capsomer/react/text";
import { Stack } from "capsomer/react/stack";
import { Field, TextField } from "capsomer/react/field";
import { FormStatus, useActionStatus } from "capsomer/react/form-status";
import { Form, Link, data, useActionData, useNavigation, useRouteLoaderData } from "react-router";
import { FormErrors } from "~/components/form-errors";
import { errorFor, fieldErrorsOf } from "~/lib/field-errors";
import type { Route } from "./+types/contact";
import type { loader as rootLoader } from "~/root";
import { pageHead, siteLabels } from "~/lib/site-meta";
import { PAGES } from "~/lib/page-names";
import { PRIVATE_PAGE_HEADERS, publicPageHeaders } from "@dustinedwards/site-runtime/edge-cache";
import { cloudflareContext } from "@dustinedwards/site-runtime/context";
import { readForm } from "@dustinedwards/site-runtime/body";
import { signInMethods } from "@dustinedwards/site-runtime/sign-in";
import { mountTurnstile } from "@dustinedwards/site-runtime/turnstile";
import { CONTACT_FORM_BYTES, submitContactForm } from "~/lib/contact-form.server";
import homeStyles from "~/styles/home-officers.css?url";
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

export const links: Route.LinksFunction = () => [{ rel: "stylesheet", href: homeStyles }];

export function meta({ matches }: Route.MetaArgs) {
  return pageHead(matches, {
    path: "/contact",
    name: PAGES.contact.name,
    description: `How to reach the ${siteLabels(matches).full}.`,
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
      <Title as="h1" size={2}>
        {PAGES.contact.name}
      </Title>

      <ul className="ho-links">
        {contactEmail ? (
          <li>
            <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
          </li>
        ) : null}
        <li>
          <Link to={PAGES.officers.path}>{PAGES.officers.name}</Link>
        </li>
        {facebookUrl ? (
          <li>
            <a href={facebookUrl}>Facebook group</a>
          </li>
        ) : null}
      </ul>

      <Stack as="section" aria-labelledby="write-heading">
        <h2 id="write-heading" className="cap-sr-only">
          Message
        </h2>
        {/* One result region that stays in the page across the post (the form leaves, the region does not), so the
            thanks is announced as text arriving in a live region and focus lands on it. */}
        <FormErrors errors={errors} post={actionData} />
        <FormStatus status={shown} />
        {sent ? null : (
          <Stack as={Form} method="post" noValidate>
            <div className="cap-grid" data-cols="2">
              <TextField
                id="contact-name"
                label="Name"
                name="name"
                type="text"
                autoComplete="name"
                maxLength={CONTACT_NAME_MAX}
                required
                error={error("contact-name")}
                defaultValue={values?.name}
              />
              <TextField
                id="contact-email"
                label="Email"
                name="email"
                type="email"
                autoComplete="email"
                required
                error={error("contact-email")}
                defaultValue={values?.email}
              />
            </div>
            <Field id="contact-message" label="Message" required error={error("contact-message")}>
              <textarea
                name="message"
                rows={6}
                maxLength={CONTACT_MESSAGE_MAX}
                defaultValue={values?.message}
                className="cap-input"
              />
            </Field>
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
