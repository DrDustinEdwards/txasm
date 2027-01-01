import { createContext, type RouterContextProvider } from "react-router";

// A route that answers with a file cannot draw an error page: React Router sends what a resource route throws as bare
// text. So such a route has a component, makes the file in its middleware (which may answer the request itself, bytes
// untouched), and on a refusal hands on to the loader, which throws it where the public layout's error page draws it with
// the header, the footer and a way home. A redirect (to sign-in) goes on as it is.
const refused = createContext<{ error: unknown } | null>(null);

type Args = { context: Readonly<RouterContextProvider> };

export function fileOrRefusal<A extends Args>(file: (args: A) => Promise<Response>) {
  return async (args: A, next: () => Promise<unknown>) => {
    try {
      return await file(args);
    } catch (error) {
      if (error instanceof Response && error.headers.has("Location")) throw error;
      args.context.set(refused, { error });
      return (await next()) as Response;
    }
  };
}

/** The route's loader: what the middleware was refused, or else the file, so the loader alone still guards it. */
export function refusalOrFile<A extends Args>(file: (args: A) => Promise<Response>) {
  return async (args: A) => {
    const failed = args.context.get(refused);
    if (failed) throw failed.error;
    return file(args);
  };
}
