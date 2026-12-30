import { DELETION_ERASED, DELETION_KEPT } from "@turnout/contract/app/deletion";
import { SITE_NAME } from "../config.js";
import { Header } from "./Header.js";
import { type GrievanceBlock, GrievanceDetails } from "./Privacy.js";

/**
 * /delete-account: the store deletion URL. It says how to delete the account in the app, what goes and what stays, and how to
 * ask without the app. The lists are the app's own, from the shared contract.
 */
export function DeleteAccount({ grievance }: { grievance: GrievanceBlock | null }) {
  return (
    <>
      <Header />
      <h1>Delete your {SITE_NAME} account</h1>
      <p>You can delete your account at any time. It takes a minute and you do not need to write to anyone.</p>
      <h2>In the app</h2>
      <ol>
        <li>Open {SITE_NAME} and go to the You tab.</li>
        <li>Tap Delete account and read what is deleted.</li>
        <li>Tap Send code to delete. We send a 6-digit code on WhatsApp to your number.</li>
        <li>Enter the code. Your account is deleted at once and you are signed out of every phone.</li>
      </ol>
      <h2>What we delete</h2>
      <ul>
        {DELETION_ERASED.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <h2>What we keep</h2>
      <ul>
        {DELETION_KEPT.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <h2>Without the app</h2>
      <p>
        If you no longer have the app or the phone, write to the grievance officer from the number on the account, or say which number it
        is. We confirm the request with you and delete the account within 7 days. It is the same deletion as in the app, and your number is
        not blocked from signing up again.
      </p>
      <GrievanceDetails grievance={grievance} />
      <p>
        <a className="link" href="/privacy">
          Privacy notice
        </a>{" "}
        <a className="link" href="/terms">
          Terms of use
        </a>
      </p>
    </>
  );
}
