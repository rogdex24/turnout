import { TERMS_SECTIONS, TERMS_VERSION } from "@turnout/contract/app/terms";
import { Header } from "./Header.js";
import { type GrievanceBlock, GrievanceDetails } from "./Privacy.js";

/** /terms: the terms of use and the review guidelines the app shows, word for word, and the grievance officer to report to. */
export function Terms({ grievance }: { grievance: GrievanceBlock | null }) {
  return (
    <>
      <Header />
      <h1>Terms of use</h1>
      <p>Version {TERMS_VERSION}</p>
      {TERMS_SECTIONS.map((section) => (
        <section key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </section>
      ))}
      <h2>Grievance officer</h2>
      <GrievanceDetails grievance={grievance} />
      <p>
        <a className="link" href="/privacy">
          Privacy notice
        </a>
      </p>
    </>
  );
}
