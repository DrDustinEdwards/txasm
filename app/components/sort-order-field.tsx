import { TextField } from "capsomer/react/field";

export function SortOrderField({
  id,
  defaultValue = 0,
  label = "Sort Order",
  labelHidden = false,
}: {
  id: string;
  defaultValue?: number;
  label?: string;
  labelHidden?: boolean;
}) {
  return (
    <TextField
      id={id}
      label={label}
      labelHidden={labelHidden}
      name="sortOrder"
      type="number"
      step="1"
      defaultValue={defaultValue}
    />
  );
}
