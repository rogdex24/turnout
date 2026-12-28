# Places

`hyderabad.json` is the list the import reads: somewhere to go alone on any day, one item each. It makes drafts only. The operator checks and
publishes them (`docs/product/guide.md`, Places).

```sh
bun run src/cli.ts places-import                      # content/places/hyderabad.json into data/hydsocial.sqlite
bun run src/cli.ts places-import <file> --db <path>
```

The photos go to the store the app uses, so it needs the server's `OBJECT_STORE`, `FILES_DIR` and `S3_*` settings. `docs/product/guide.md`, Places,
has the command for production.

The file is a JSON array. Every field is required, an unknown one is refused, and one fault stops the whole file before anything is written.
`placesFileSchema` in `src/ingestion/placesImport.ts` is the exact shape, and `test/fixtures/places.json` is an example with places that do not exist.

| Field | What it is |
|---|---|
| `qid` | The Wikidata item, such as `Q123`. `""` when there is none. The import finds a place again by it, and by its name otherwise. |
| `name` | At most 80 characters. |
| `kind` | `walk`, `water`, `heritage`, `museum`, `arts`, `market` or `quiet`. |
| `line` | One true sentence about what is there. At most 140 characters. |
| `line_sources` | Where that sentence is from: https addresses. They stay in the file, for whoever checks it. |
| `alone` | What one person can do there. At most 140. |
| `heads_up` | What the place itself asks for, such as covered shoulders. At most 140, `""` when there is nothing. |
| `official_url` | The place's own page, https. `""` when there is none. |
| `lat`, `lng` | The point, inside the Hyderabad box. |
| `point_source` | `wikidata`, `osm` or `manual`. `osm` puts OpenStreetMap's credit on the page. |
| `area` | A slug from `src/catalog/area.ts`. |
| `photo.commons_file` | The file's name on Wikimedia Commons, with or without `File:`. |
| `photo.author`, `photo.licence`, `photo.licence_url`, `photo.file_page` | The credit, printed on the page. Both addresses are https. |

Running it again is safe. A draft nobody has touched takes what the file says now. The words of a place the operator has saved or published are left as
they are, and the import says so. The admin has no field for the photo and its credit, so a draft always takes the file's, and a published place takes
them once it is unpublished. A photo that is already stored is not fetched again. One that failed, or whose file is gone from the store, is fetched at
the next run, for an edited or a published place too. When Wikimedia asks us to slow down twice, the run stops asking for photos: run it again later. A draft that was deleted comes back while it is in the file.

`test/places.test.ts` checks every JSON file here against the shape and the words we do not use.
