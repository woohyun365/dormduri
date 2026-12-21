# Web legal

`apps/web/src/legal` owns legal document reading for `/terms`, `/privacy`, the landing revision line and the signup
consent step. The consent step's screen is [`src/screens/auth`](../screens/auth/README.md)'s. The public
`/terms`·`/privacy` screens are the new screen layer's [`src/screens/legal`](../screens/legal/README.md); their routes
call the loaders here and pass each load state to it.

- `api/`: public reading loaders (`legal-document.server.ts`), the version address check Proxy runs
  (`legal-version-address.server.ts`), the last success store (`legal-last-success.store.ts`), the signup documents
  (`legal-documents-bundle.api.ts`) and response validation. The Web keeps no copy of a legal document body.
- `model/`: Web-only load states derived from `@repo/legal-contract` contracts. Add
  `hooks/` or `fixtures/` only when a concrete runtime owner appears; do not create empty owner
  directories.
- `test-support/`: test-only legal documents built from the API legal seed
  (`apps/api/prisma/seed-data/reference/`). Tests, stories and the Playwright fixture read their
  legal text from here; production code may not import it (eslint `import/no-restricted-paths`).

Public reading:

- Each `/terms`·`/privacy` request asks the user API for the page (`/api/legal/documents/:kind/page`,
  3 s timeout). A version address (`?version=`) then asks for that version's comparison table
  (`/versions/:versionKey/comparison`); the document's own address shows none and does not ask
  (Owner 2026-12-12). When the page came from the kept file the API did not answer, so the comparison is
  read from its kept file only (`lastSuccess: 'only'`) and a stalled API holds the first response once
  (Owner 2026-11-27): about 3 s, or about 2 s at a version address, which Proxy checks first (below).
- The landing (`/`) reads the revision notices (`/api/legal/revision-notices`) with 500 ms
  (`timeoutMs`) so a stalled API does not hold its first response, and keeps no copy and serves none
  (`lastSuccess: 'none'`): a kept copy can name a version already in force (Owner 2026-11-26).
- Otherwise a contract response is the published version and is kept as the last success of that request (a
  file per endpoint, kind and version key, written as a temporary file then renamed in the same
  directory, `DORMDURI_LEGAL_LAST_SUCCESS_DIR`). The API answers from its database or from its
  in-memory versions; the Web does not tell them apart.
- The same response of a request is not written again within 10 s of this Web process writing it
  (`LEGAL_LAST_SUCCESS_REWRITE_INTERVAL_MS`, D-LC17), so a burst of page requests is not a burst of
  file writes; the kept file's checked time can lag by up to 10 s. A different response, a clock
  that moved back, or a file removed or replaced since is written at once. Every request still asks
  the API.
- An API `404 LEGAL_DOCUMENT_VERSION_NOT_FOUND` for a version address shows "no such version" and
  deletes that version's file. A malformed `?version=` shows the same without calling the API.
- "No such version" answers HTTP 404 with that page in its server HTML (#1018). Next draws a page's
  `notFound()` as an empty error shell whose page arrives only after hydration, so Proxy (`src/proxy.ts`) checks a
  version address before the page renders: the same page read with 2 s (`LEGAL_VERSION_CHECK_TIMEOUT_MS`), no copy
  kept or served (`lastSuccess: 'none'`), and like that read the API 404 deletes the version's file. It marks the
  request (`x-dormduri-legal-version-check`; Proxy takes every `/terms`·`/privacy` request and drops a request's own
  mark). `missing` answers 404 and the page draws the page without reading. `unanswered` (no answer within 2 s, no
  connection, an error status, another 404, a body outside the contract) sends the page to its kept file only
  (`lastSuccess: 'only'`), so a version the API did not answer shows its file or "cannot be loaded", not 404
  (Owner 2026-12-05). A version the API answered is read again by the page, so an existing version address reads
  the API twice (Owner 2026-12-05); an API that stalls between the two reads holds it up to 2 s and then 3 s. A
  client navigation's RSC request is not checked; the page's own read and `notFound()` answer it.
- Any other failure (no connection, timeout, error status, a body outside the contract) shows the
  kept file again after checking it with the shared schema, with the time it was checked; without
  a valid file the page says the document cannot be loaded. Each answer from a kept file, and each
  response the Web could not keep, writes one `web_legal_last_success` operational log line
  (endpoint, kind, version key, and the checked time or the file system error code of the failed
  write; no text, no reader).
- The Web never decides which version is in effect or scheduled; the API owns those rules.
- The kept files live in a runtime volume, so the store's paths carry Turbopack ignore comments:
  a dynamic path would make the build trace the whole project into the server output.
- A shown document carries a hidden source mark (`data-dormduri-legal-source`, `published` or
  `last-success`). The Web deploy smoke keeps a new Web only when both routes are marked
  `published` (`infra/user-host/ssm/deploy.sh`); the public screen (`src/screens/legal`) draws it.
- Signup needs the active bundle from the API: without it the consent step blocks signup and offers
  to load again. There is no Web copy of the version ids. Its BFF route passes the one client
  address the public edge wrote on to the API (`x-forwarded-for`), as the re-consent route does,
  because the API counts that route under its per-client limit.
- `robots.txt` keeps crawlers off version addresses (`/privacy?version=`, `/terms?version=`); the
  current `/privacy` and `/terms` stay open.

Rules:

- Do not import `apps/web/src/constants/legal/**` from `/terms` or `/privacy` routes.
- Signup consent must use active legal document ids for `terms`, `personal data collection/use consent`, `age notice`, and shown `privacy policy`.
- Treat privacy policy as a public notice/read evidence, not as a signup consent checkbox.
- Do not store full legal document bodies in browser storage. The last success files live on the
  Web server only and hold public documents only.
- The public screens' copy, version labels and header rules belong to
  [`src/screens/legal/README.md`](../screens/legal/README.md). Route metadata must not repeat the
  service name (the root title template adds `돔두리 | `).

Release handoff:

- Legal text changes go through the backoffice draft, approval and publication path
  (`docs/runbooks/legal-publication.md`); the seed holds the first versions only.
- Document id, version and effective-date rules belong to
  [legal-basis.md LB-R6](../../../../docs/policies/legal-basis.md).
- `test-support/legal-seed-documents.test.ts` checks the seed versions in effect and the first
  revision drafts: the inquiry email equals the footer address the Landing and Legal screens share
  (`src/screens/ui/model/serviceNotices.ts`), the overseas transfer and retention tables. It runs in the Web unit test target (`web:ci:test`), whose inputs include the API
  legal seed files (`webTestSeeds` in `nx.json`), so a change to only those files selects it.

Verification surface:

- The `/terms`·`/privacy` screens, routes and their e2e are listed in the
  [screens/legal README](../screens/legal/README.md#검사); the e2e last-success case shows that the
  routes read per request (the check time appears when the API cannot be read).
- Loader tests cover each failure kind, the 404 file deletion, malformed version keys without an
  API call, the timeout, an invalid kept file, and a write failure that still shows the published
  version.
- Playwright Web-only smoke (no API) renders `/terms` and `/privacy` from last success files the
  global setup writes from the seed (`e2e/support/legal-last-success-fixture.ts`);
  the cross-app `e2e/legal.spec.ts` at the repository root covers the published path against the seeded API.
- Signup legal tests must cover stale legal document ids, the blocked step without the bundle, no
  full-body browser storage, and required consent separation from privacy-policy read evidence.
- The window that shows a consent document belongs to [`src/screens/auth`](../screens/auth/README.md)
  (`components/LegalDocumentWindow.tsx`), on the shared modal layer (`src/screens/ui/overlay/ModalLayer.tsx`).
  Its tests cover Esc, the close button, the focus given back and the page held still. Keeping the keyboard
  inside and the page behind inert is the browser's part of a native modal dialog.
