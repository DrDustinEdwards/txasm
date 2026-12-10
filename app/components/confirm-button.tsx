import type { ButtonHTMLAttributes } from "react";
import { confirmSubmit } from "capsomer/behavior/confirm-dialog";

/**
 * A submit button that asks first: Capsomer's confirm dialog says what will happen and how many it reaches, and the
 * form is sent only when the person confirms it. For an action on many records at once (a bulk email, a rebuild).
 */
export function ConfirmButton({
  confirm,
  children,
  ...button
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "onClick"> & {
  confirm: Parameters<typeof confirmSubmit>[1];
}) {
  return (
    <button type="submit" onClick={(e) => confirmSubmit(e, confirm)} {...button}>
      {children}
    </button>
  );
}
