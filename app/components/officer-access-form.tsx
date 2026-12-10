import { Form } from "react-router";
import { Check, TextField } from "capsomer/react/field";
import { Stack } from "capsomer/react/stack";
import { Text, Title } from "capsomer/react/text";
import { ConfirmForm } from "~/components/confirm-form";
import { OFFICER_AREAS, OFFICER_AREA_NAMES, type OfficerArea } from "~/lib/officer-areas";

export interface OfficerAccess {
  email: string;
  areas: OfficerArea[];
}

/**
 * A current officer's way into the admin area, in their edit panel on the admin Branch Officers page: the account they
 * sign in with and one tick per area. Shown to an admin only; the page's action refuses anyone else.
 */
export function OfficerAccessForm({
  officerId,
  name,
  listedEmail,
  access,
  submitting,
}: {
  officerId: string;
  name: string;
  /** The email printed on the officers page, offered as the account's until an admin says otherwise. */
  listedEmail: string;
  access?: OfficerAccess;
  submitting: boolean;
}) {
  const p = `access-${officerId}`;
  return (
    <Stack as="section" gap={4} id="access" aria-labelledby={`${p}-heading`}>
      <Title as="h3" size={5} id={`${p}-heading`}>
        Admin Area Access: {access ? "On" : "Off"}
      </Title>
      <Stack gap={4}>
        <Stack as={Form} method="post" noValidate gap={4}>
          <input type="hidden" name="intent" value="access" />
          <input type="hidden" name="id" value={officerId} />
          <TextField
            id={`${p}-email`}
            name="accountEmail"
            label="Email they sign in with"
            type="email"
            defaultValue={access?.email ?? listedEmail}
          />
          <Stack as="fieldset" gap={2}>
            <Text as="legend" weight="strong">
              Areas
            </Text>
            {OFFICER_AREAS.map((area) => (
              <Check
                key={area}
                name="areas"
                value={area}
                label={OFFICER_AREA_NAMES[area]}
                // Every area is ticked for a new officer; one who has access shows what they have.
                defaultChecked={access ? access.areas.includes(area) : true}
              />
            ))}
          </Stack>
          <button type="submit" disabled={submitting} className="cap-btn">
            {access ? "Save Access" : "Give Access"}
          </button>
        </Stack>
        {access ? (
          <ConfirmForm
            intent="access-remove"
            fields={{ id: officerId }}
            confirm={{ title: `Remove ${name}'s access?`, action: "Remove access" }}
          >
            Remove Access<span className="cap-sr-only"> for {name}</span>
          </ConfirmForm>
        ) : null}
      </Stack>
    </Stack>
  );
}
