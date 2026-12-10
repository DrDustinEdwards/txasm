import { data, redirect } from "react-router";
import { multipartBoundary, readForm } from "@dustinedwards/site-runtime/body";
import { requireArea } from "~/lib/auth.server";
import { FieldErrors, ValidationError, getDataAccess } from "~/lib/data-access";
import { createDocument, optionalText, seasonValue } from "~/lib/document-upload.server";
import type { DocumentCategory } from "~/lib/document-vocab";
import { formError, optionalId, parseYear, FORM_LIMIT } from "~/lib/form.server";
import { requireFields } from "~/lib/admin-form.server";

/**
 * The documents' one action, for the list (which posts nothing now) and for the upload and edit page: an upload (a
 * multipart body), a change to a document's details, or its removal. A refusal comes back as the form's error, the
 * missing title or file at its field.
 */
export async function documentAction(request: Request, env: Env) {
  const { actor } = await requireArea(request, "content");
  const da = getDataAccess(env);

  try {
    if (multipartBoundary(request.headers.get("Content-Type"))) {
      try {
        return await createDocument(request, env, da, actor);
      } catch (error) {
        // The upload reader names the missing file in words; the page marks the file field with them.
        if (error instanceof ValidationError && error.message === "Choose a file to upload.") {
          throw new FieldErrors([{ id: "file", text: error.message }]);
        }
        throw error;
      }
    }

    const form = await readForm(request, FORM_LIMIT);
    const intent = String(form.get("intent") ?? "");
    if (intent === "remove") {
      const id = String(form.get("documentId") ?? "");
      if (id) {
        await da.documents.remove(actor, id, async (file) => {
          const bucket = file.source === "generated" ? env.BOOKS : env.UPLOADS;
          await bucket.delete(file.r2Key);
        });
      }
      return redirect("/admin/documents");
    }

    if (intent === "update") {
      requireFields(form, { title: "a title" });
      const id = String(form.get("documentId") ?? "");
      const category = String(form.get("category") ?? "") as DocumentCategory;
      await da.documents.update(actor, id, {
        category,
        title: String(form.get("title") ?? ""),
        year: parseYear(form.get("year")),
        season: seasonValue(form.get("season")),
        editionId: optionalId(form.get("editionId")),
        editor: optionalText(form.get("editor")),
        slug: optionalText(form.get("slug")),
        status: form.get("publish") && category !== "brand_image" ? "published" : "draft",
      });
      return redirect("/admin/documents");
    }
  } catch (error) {
    return formError(error);
  }

  return data({ error: "Unknown action." }, { status: 400 });
}
