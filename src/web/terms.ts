import { htmlResponse } from "./html.js";
import { renderDocument } from "./site/Document.js";
import type { GrievanceBlock } from "./site/Privacy.js";
import { Terms } from "./site/Terms.js";

/** The terms URL the stores and the app link to. The text is the shared contract's; the grievance block comes from the host's settings. */
export function termsPage(grievance: GrievanceBlock | null): Response {
  return htmlResponse(renderDocument({ title: "Terms of use", children: Terms({ grievance }) }));
}
