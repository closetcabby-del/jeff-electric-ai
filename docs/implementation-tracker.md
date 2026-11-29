# Implementation tracker

| Phase | Status | Evidence and pending work |
| --- | --- | --- |
| 1. Platform verification | Documented and dry-run tested | Official Addon Kit, action, menu, event, permissions, Client SDK and diary documentation reviewed. Physical iPhone rendering and native role enforcement still need a live smoke test using a designated fictional job. |
| 2. Chat UI | Browser-tested with fictional data | Desktop and iPhone-sized touch layout, dark mode, quick actions, Markdown, copy, regenerate, history, confirmations and settings. |
| 3. ServiceM8 integration | Implemented and adapter-tested | Read-only manifest and native event handler. Simulated job, email, attachment and authorization wire behavior. Live account binding and endpoint-by-endpoint verification remain pending. |
| 4. OpenAI | Implemented and protocol-tested with simulation | Responses request, streaming parser, vision inputs and provider failure handling. Credential and live metered test pending. |
| 5. Staff access and administration | Implemented and tested with fictional identities | Active staff can open and view their current job through ServiceM8. Settings and audit remain administrator-only. The production candidate awaits a real menu and provider-permission smoke test. |
| 6. Knowledge | Implemented for Excel, Sheets and approved documents | Approved exact SKU and unambiguous complete name matching tested with fictional data. The candidate Excel workbook layout was inspected from Drive. Confirm that it is the canonical release and verify the runtime permissions before going live. |
| 7. Business actions | Simulated diary save tested | Preview, confirmation, duplicate blocking, audit, and read-only controls tested. Live Diary scope and approval pending. Quote, message, update and follow-up text are drafts. |
| 8. QA | Automated fictional tests and protocol simulations | Physical iPhone, native ServiceM8 window, real provider contracts, production database and rollback have yet to be tested. |
| 9. Deployment | Runbook complete | Vercel, database and ServiceM8 deployments require private targets and authorization. |

## Remaining boundaries

- The job history combines available notes, communication records and relevant attachment metadata. A complete native diary timeline and quote or invoice PDF content are outside this release.
- The company menu works with approved company knowledge and draft requests without scanning jobs across the business.
- Google Drive supports one approved price workbook or Sheet and a bounded list of native Google Docs, DOCX, text and text-based PDF files. Image-only PDFs require an approved text version.
- Production writes are disabled. No execution endpoint exists for messages, quote modifications, status changes, invoices, payments or ServiceM8 record deletion.
