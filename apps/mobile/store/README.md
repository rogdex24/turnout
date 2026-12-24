# Store files

Everything the owner pastes into Play Console and App Store Connect for the Turnout guide app, in one place. Nothing here is secret.

## Google Play

| File | What it holds | Status |
| --- | --- | --- |
| `listing/en-IN/title.txt` | App name, 30 characters at most | Ready |
| `listing/en-IN/short-description.txt` | Short description, 80 at most | Ready |
| `listing/en-IN/full-description.txt` | Full description, 4000 at most | Ready |
| `data-safety.md` | The Data safety form, every answer traced to a line of `docs/technical/data-map.md` | Answers ready. Owner first settles "Deletion and PostHog" in it, then enters it |
| `console-fields.md` | Links, App access note for the reviewer, content rating, target audience, category | Ready, placeholders for the domain and the reviewer values |
| `permissions.md` | The permissions the build asks for, location among them, and the ones it blocks | Checked, owner compares the merged manifest |
| `screenshots.md` | The shots for both stores, with captions | List ready; five stories still to add and capture |

## Apple App Store

| File | What it holds | Status |
| --- | --- | --- |
| `app-store/name.txt`, `subtitle.txt`, `promotional-text.txt`, `description.txt`, `keywords.txt` | The listing text, within Apple's limits (30, 30, 170, 4000, 100) | Ready |
| `app-store/fields.md` | URLs, category, age rating answers, App Review notes with the demo account, export compliance | Ready, placeholders for the domain and the reviewer values |
| `app-store/privacy-labels.md` | App Privacy answers, traced to `docs/technical/data-map.md` | Ready, owner enters them |
| `app-store/privacy-manifest.md` | The required-reason APIs in `ios.privacyManifests` and where each comes from | In `app.config.ts`, tested |

`config/storeListing.test.ts` fails when a listing text goes over its store's limit, uses a banned word ("verified", "ID check", "KYC", "safe", "screened", "no strangers", or loneliness copy), has an em dash or an emoji, when an App Store keyword has stray spaces or repeats a word of the name, or when `data-safety.md` or `app-store/privacy-labels.md` cites a `table.column` that is not in `docs/technical/data-map.md` or leaves out a required one.

Rules the listings follow:

- No "verified", "ID check", "KYC" or "safe" claims. Turnout does not check members or hosts, and no text says it does.
- "Alone" is used the way the promise uses it: you can go on your own and be welcomed. Never pity: no "lonely", "no friends" or "nobody to go with" (`docs/product/go-to-market.md` 7.1).
- No first-hand claims about events by the operator (7.3). Reviews are members' words.
- Every statement about data matches `docs/product/privacy-policy.md` and `docs/technical/data-map.md`. If one of them changes, change the listings and both privacy forms in the same commit.
