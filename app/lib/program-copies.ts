// A meeting's program page with no program yet is a stub that links the archive: it gets no Markdown copy, neither at
// its .md address nor for an agent that asks for text/markdown. The copies come from Prelum's markdownCopies, which can
// only skip by path, so this sits in front of it and hands those requests, and the stub's own HTML (which would
// otherwise advertise the missing copy in a Link header), to the plain site handler.
type Handler = (request: Request, env: Env, ctx: ExecutionContext) => Promise<Response>;

const PROGRAM_PATH = /^\/meetings\/([^/]+)\/program(\.md)?$/;

export function withProgramCopies(
  copies: Handler,
  plain: Handler,
  hasProgram: (env: Env, slug: string) => Promise<boolean>,
): Handler {
  return async (request, env, ctx) => {
    if (request.method !== "GET" && request.method !== "HEAD") return copies(request, env, ctx);
    const found = PROGRAM_PATH.exec(new URL(request.url).pathname);
    if (!found) return copies(request, env, ctx);
    // The HTML of a stub carries no Link: rel=alternate to a .md that would 404 either, so it also goes plain.
    if (await hasProgram(env, found[1]!)) return copies(request, env, ctx);
    return plain(request, env, ctx);
  };
}

/** /llms-full.txt is the whole site as one text file, 700 KB, rebuilt from every page: an hour's cache, not a rebuild per fetch. */
export function cacheLlmsFull(inner: Handler): Handler {
  return async (request, env, ctx) => {
    const response = await inner(request, env, ctx);
    if (!response.ok || new URL(request.url).pathname !== "/llms-full.txt") return response;
    const cached = new Response(response.body, response);
    cached.headers.set("Cache-Control", "public, max-age=3600");
    return cached;
  };
}
