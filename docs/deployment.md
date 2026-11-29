# Private deployment and rollback

## GitHub and cloud environments

Use the `jeff-electric-ai` GitHub repository for source control. Keep account identifiers, internal source links, credentials and real records in private configuration. GitHub Actions builds the app, checks the official Addon Kit bundle and exercises the fictional suite. Staging uses Vercel Preview. Production can run on a dedicated Neon project. The app shell is reachable for embedding. Its API and all company data require an authenticated ServiceM8 launch. Keep the ServiceM8 add-on private.

The browser embedding policy permits approved ServiceM8 HTTPS ancestors. Confirm the actual ancestor and sandbox behavior on desktop and on iPhone before going live. The manifest currently uses the vendor's sample public action icon because the manifest requires a reachable image URL. The assistant itself uses the Jeff Electric AI yellow sparkle. Replace the manifest icon with a company-approved public icon asset during release, if available.

## Production on Neon Functions

The Node.js 24 entry point serves the existing UI and API at a single HTTPS origin. Build and test the deployment module with `npm ci` and `npm test`. Upload only `dist/neon/index.mjs` as the root entry. The CLI command below expects an authenticated session and explicit project and branch IDs from private deployment configuration.

```sh
neon functions deploy jeffelectricai --src dist/neon/index.mjs --no-bundle \
  --project-id "$NEON_PROJECT_ID" --branch "$NEON_BRANCH_ID" --wait
```

Override both `DATABASE_URL` and `DATABASE_URL_UNPOOLED` with connection strings for `jeff_ai_app` in the function's secret configuration. The API refuses the default database owner. Verify a database round trip using this login. Configure the four leadership identities, ServiceM8 account UUID, encryption key and paired launch secret in the corresponding private environments. The zero-dollar AI budget and diary write restrictions apply in production. An unauthenticated launch must fail even after the API is configured.

Use the returned invocation origin for `APP_ORIGIN` on the activated ServiceM8 add-on. Verify the company menu and a fictional job action in the live account. Schedule the existing authenticated purge endpoint on this host to enforce retention and expiration. [Neon deployment](https://neon.com/docs/compute/functions/deploy) · [Function environment variables](https://neon.com/docs/compute/functions/environment-variables)

## Configure an isolated staging account

1. Confirm the account and the four staff UUIDs and confirm each can access the expected job and finance records under their existing ServiceM8 permissions. Use only fictional records for initial tests.
2. Create a dedicated database and apply the baseline schema from the cloud workspace with `node scripts/database.js` and approved migration credentials. Give the runtime separate credentials for SELECT, INSERT, UPDATE and DELETE on these app tables plus identity-sequence use.
3. Configure encrypted Vercel environment settings using [.env.example](../.env.example). Use independent random values for launch, database encryption and cron credentials. Keep diary writes disabled. Keep the permission validation flag off until performing authorized checks with fictional records.
4. Connect the approved, dedicated OpenAI project using the secure key flow. Keep the app budget at zero until a test spend is approved. Configure a restricted Google service account without domain-wide delegation. Enable the Sheets and Drive APIs and share only the approved files. Set the workbook format or Sheet range and approved source IDs in Vercel.
5. Run `npm ci`, `npm run staging:preflight`, `npm test`, `npm run test:browser` and `npm run addon:check` from the release commit. Deploy to the private staging project after approval. Verify the daily purge reporter and the unauthenticated API rejection.
6. Use the official Addon Kit browser login from Codex Cloud with `manage_addons` and the read scopes in `addon.jsonc`. Verify the selected account with `npx addon-kit whoami`. Run `npx addon-kit deploy` only against the approved isolated account. The first deploy can activate the add-on immediately. Use the encrypted `npx addon-kit secret put APP_ORIGIN` and `npx addon-kit secret put LAUNCH_SECRET` prompts to configure the add-on.
7. Test the native job and company menu actions on desktop and a physical iPhone. Confirm the correct job number, expected fields, authorized identities, denial for another staff member and denial of cross-job data. Verify each endpoint under the actual role and scopes. Enable `SM8_PERMISSION_VALIDATED=true` only on the isolated fictional staging project to run the review. Keep it off in production until staging verifies staff-level enforcement. Enable a staging budget and verify one fictional OpenAI turn, one image turn and one quote against a known approved SKU.
8. Request production deployment approval after staging passes. Use a distinct production database and secrets. Verify the allowlist and model spend cap. Follow an approved data processing and privacy review before using production customer data.

Run the preflight from an authorized cloud shell with the staging values injected as environment variables, including the ServiceM8-side `APP_ORIGIN`. It prints configuration names and corrective guidance without printing their values. It performs no network calls and does not validate access to any provider. Complete the ServiceM8, database, AI, and Drive smoke tests separately.

For the Excel format, confirm the authoritative workbook and set `PRICE_SOURCE_FORMAT=published-workbook`, its Drive ID in `PRICE_SHEET_ID`, and the release currency in `PRICE_BOOK_CURRENCY`. The adapter validates the Price Book headers, reads its Published price cells and excludes Custom Quote lines. Internal costs, prior prices and subcontractor pay are excluded.

For the Google Sheet format, the configured range must include one header row with these columns in this order. Use no more than 2,000 data rows.

```text
sku | name | unit | currency | amount | status
```

An eligible price has status `approved`, a three-letter currency and a nonnegative amount with up to two decimal places. Exact SKUs take precedence over name matching. Duplicate approved SKUs are rejected. The app displays a unit-price reference and leaves quantities and tax for review. `DRIVE_SOURCES_JSON` is an array of objects with a Drive file `id` and human-readable `label`. Sources can be native Docs, DOCX, text and text-based PDFs. Maximum file size is 2 MB. PDF extraction is limited to the first 30 pages. Only the configured files are fetched. Approve current SOPs, operating procedures and quote or reply templates before granting runtime access.

## Release the diary action

Use an instrumented fictional staging job. Add `publish_diary_items` to a separately approved manifest and authorize the scope with OAuth. Enable `DIARY_WRITE_APPROVED` and turn read-only off only in staging. Confirm the proposed text, actor, job and receipt. Repeat the same confirmation concurrently and verify there is one immutable item. Review a simulated timeout and verify the app blocks retries when the outcome is ambiguous. Request separate approval before enabling this action in production.

## Rollback and recovery

1. Turn on the emergency switch in Settings. For an operator-level stop, set `EMERGENCY_DISABLED=true` on Vercel and redeploy or disable the native add-on for the intended account. Disable diary writes when investigating write behavior.
2. Restore the previously verified immutable Vercel deployment. Confirm the active environment variables and database schema are compatible. The baseline schema is additive and does not require destructive rollback. Future schema changes need an explicit compatibility review.
3. Check out the previous release tag in Codex Cloud. Confirm the ServiceM8 account and slug, run the Addon Kit dry run, and redeploy that approved version if the native launch must be rolled back.
4. Replay fictional desktop and iPhone launch, authentication and chat smoke tests. Compare audit records and diarized receipts if a write had been enabled. A diary entry is immutable under the API. Use ServiceM8's approved correction workflow for an erroneous live item.
5. Verify the read-only state, spending cap and disabled write flag before reopening the add-on. Document the affected release and time range.

[Addon Kit commands](https://developer.servicem8.com/docs/addon-kit) · [Vercel Node.js functions](https://vercel.com/docs/functions/runtimes/node-js) · [Vercel rollback](https://vercel.com/docs/deployments/instant-rollback)
