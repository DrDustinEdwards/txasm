import { FieldSet } from "capsomer/react/field";
import { Text } from "capsomer/react/text";
import { formatMoney } from "@dustinedwards/site-runtime/money";
import { errorProps, FieldError } from "~/components/form-errors";
import { MAX_ADDON_QUANTITY } from "~/lib/vocab";

/** The add-ons of a meeting, each with a quantity to choose: the same list when registering and when changing. */
export function AddonList({
  addons,
  quantities,
  error,
}: {
  addons: Array<{
    id: string;
    label: string;
    priceCents: number;
    currency: string;
    description?: string | null;
    /** No place is left: shown as Full and not choosable, as a full registration type is. */
    full: boolean;
  }>;
  quantities: Record<string, number> | undefined;
  error: (id: string) => string | undefined;
}) {
  if (addons.length === 0) return null;
  return (
    <FieldSet legend="Add-ons">
      <ul className="divided">
        {addons.map((fee) => (
          <li key={fee.id} className="addon-row row-pad">
            <label htmlFor={`addon-${fee.id}`}>
              <strong>{fee.label}</strong>{" "}
              <span className="tabular">
                {fee.full ? "Full" : `${formatMoney(fee.priceCents, fee.currency)} each`}
              </span>
              {fee.full ? (
                <Text as="span" size="small" tone="muted" className="block">
                  No places are left.
                </Text>
              ) : null}
              {fee.description ? (
                <Text as="span" size="small" tone="muted" className="block">
                  {fee.description}
                </Text>
              ) : null}
            </label>
            <input
              id={`addon-${fee.id}`}
              name={`addon:${fee.id}`}
              {...errorProps(`addon-${fee.id}`, error(`addon-${fee.id}`))}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_ADDON_QUANTITY}
              disabled={fee.full}
              defaultValue={fee.full ? 0 : (quantities?.[fee.id] ?? 0)}
              className="cap-input quantity"
            />
            <FieldError id={`addon-${fee.id}`} error={error(`addon-${fee.id}`)} />
          </li>
        ))}
      </ul>
    </FieldSet>
  );
}
