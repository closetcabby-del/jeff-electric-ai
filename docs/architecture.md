# Architecture

## ServiceM8 entry points

The manifest registers the same assistant on desktop and iPhone job actions and in the desktop Addons and iPhone More menus. The launch function reads the native account, staff and job UUIDs. A company menu session has no job UUID and does not query jobs account-wide. Desktop uses the supported modal; the app uses its supported window. The back button uses the Client SDK window close bridge.

ServiceM8 hosts the launch function and issues a short-lived OAuth token. Its documented 15-second duration is shorter than the budget for some useful model responses. The Neon Functions production entry point serves the embedded UI and API. Production job chat uses the configured OpenAI project and verified ServiceM8 permissions. Jeff Electric has no separate monthly app limit. Diary writes require their own approval. PostgreSQL provides the atomic reservations, token exchange and diary claims that must survive concurrent functions. The backend supports authentication without third-party cookies.

[Addon Kit](https://developer.servicem8.com/docs/addon-kit) · [Private add-ons](https://developer.servicem8.com/docs/create-private-addon-with-ai) · [Manifest](https://developer.servicem8.com/docs/manifest-reference) · [Native event schema](https://developer.servicem8.com/docs/sample-event-data) · [Client SDK](https://developer.servicem8.com/docs/client-api) · [Simple Function limits](https://developer.servicem8.com/docs/frequently-asked-questions)

## Turn flow

1. Native ServiceM8 sends the launch event. The server-side function posts the trusted identity, job and OAuth token to the private application API.
2. The backend authenticates the server-to-server launch, checks the configured ServiceM8 account and issues a one-use opaque ticket. Native staff identity and job binding are carried in this session. The UI redeems it for a 12-minute session bound to that identity and job.
3. The backend checks the signed current job with a fresh impersonated ServiceM8 read before returning job details or saved job conversations. ServiceM8 requires an active staff identity for impersonation. The company menu and administrative routes verify the caller’s active staff record directly. Organization settings and audit independently require the configured administrator mapping.
4. When chat is configured and funded, per-turn source selection reads relevant records. Translate-only turns omit job and Drive context from the model payload. Bounded conversation history, source excerpts and eligible images feed one OpenAI Responses API call.
5. The API streams chat deltas. For quote requests it waits for the result and adds a server-generated approved price table. The server audits completion and saves encrypted history. Diary writes also require installation validation, deployment approval, read-only mode off and explicit confirmation.

[ServiceM8 REST overview](https://developer.servicem8.com/docs/rest-overview) · [ServiceM8 authorization](https://developer.servicem8.com/docs/authentication) · [OpenAI Responses API](https://developers.openai.com/api/docs) · [OpenAI streaming](https://developers.openai.com/api/docs/guides/streaming-responses) · [OpenAI vision](https://developers.openai.com/api/docs/guides/images-vision)

## Data boundaries

| Category | Implementation |
| --- | --- |
| Job | Number, title from the job name or description, status and description. |
| Customer | Company display name on customer-related requests. Phone numbers and email addresses are excluded from structured customer fetches. |
| History | Job-scoped notes, SMS and email records using their own read scopes. ServiceM8's add-on diary publishing endpoint is create-only and gives no full diary read access. |
| Scheduling and readiness | Scheduled job activities, allocations, assignee names and checklist records where returned. |
| Attachments, quotes and invoices | Job attachment metadata. Downloads are limited to up to two eligible low-detail photos per request. Quote and invoice PDF extraction is outside this release. |
| Materials and payments | Job material names and quantities. Payment amounts and dates are fetched for financial questions. Card details and payment methods are excluded. |
| Google Drive | Configured Google Docs, DOCX, text and text-based PDFs, plus one authoritative Excel workbook or Google Sheet. Excerpts are selected from approved documents by matching the request. The sheet footer is generated from current approved SKU records. |
| Company-wide | Internal knowledge and freeform drafting. No cross-job financial or customer search. |

Lists use bounded results, and image analysis is based on the files that meet type and size checks. ServiceM8 APIs can expose different fields and permissions from the native app. Test the actual account and staff roles before enabling requests.

[Job diary publishing](https://developer.servicem8.com/docs/posting-an-add-on-job-diary-item) · [Email history](https://developer.servicem8.com/reference/listemailmessages) · [SMS history](https://developer.servicem8.com/reference/listsmsmessages) · [Attachment downloads](https://developer.servicem8.com/reference/downloadattachmentfile)
