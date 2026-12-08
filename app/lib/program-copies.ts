// A meeting's program page with no program yet is a stub that links the archive: it gets no Markdown copy, neither at
// its .md address nor for an agent that asks for text/markdown. The copies come from Prelum's markdownCopies, which can
// only skip by path, so this sits in front of it and hands those requests to the plain site handler.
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
    const asksForMarkdown =
      Boolean(found[2]) || /text\/markdown/i.test(request.headers.get("Accept") ?? "");
    if (!asksForMarkdown || (await hasProgram(env, found[1]!))) return copies(request, env, ctx);
    return plain(request, env, ctx);
  };
}
