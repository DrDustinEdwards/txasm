import { getDataAccess } from "../app/lib/data-access";

// A database handle that lets one other write land the moment the code is about to write (a batch, or a statement
// that matches), to stand in for someone else's change between the code's read and its write.
export function actingBefore(d1: D1Database, match: RegExp, act: () => Promise<unknown>) {
  let done = false;
  const first = async () => {
    if (done) return;
    done = true;
    await act();
  };
  const wrap = <T extends object>(target: T, sql?: string): T =>
    new Proxy(target, {
      get(t, key) {
        const value = Reflect.get(t, key) as unknown;
        if (key === "bind") {
          return (...args: unknown[]) =>
            wrap((value as (...a: unknown[]) => object).apply(t, args), sql);
        }
        if (key === "batch") {
          return async (statements: unknown[]) => {
            await first();
            return (value as (s: unknown[]) => Promise<unknown>).call(t, statements);
          };
        }
        if (key === "prepare") {
          return (text: string) => wrap((value as (s: string) => object).call(t, text), text);
        }
        if (sql && match.test(sql) && (key === "run" || key === "all" || key === "raw")) {
          return async (...args: unknown[]) => {
            await first();
            return (value as (...a: unknown[]) => Promise<unknown>).apply(t, args);
          };
        }
        return typeof value === "function" ? (value as () => unknown).bind(t) : value;
      },
    });
  return getDataAccess({ DB: wrap(d1) } as unknown as Env);
}

/** An author's withdrawal that lands between the code's read and its write. */
export const withdrawingBefore = (d1: D1Database, match: RegExp, abstractId: string) =>
  actingBefore(d1, match, () =>
    d1.prepare("UPDATE abstract SET status = 'withdrawn' WHERE id = ?").bind(abstractId).run(),
  );
