# Jeff Electric AI

A private ServiceM8 add-on for active staff in the configured Jeff Electric account. Open it from a job card to view the current job and your conversation history. Organization settings and audit data require administrator access. Paid AI and diary writes follow the existing deployment and organization settings. The current production configuration keeps both disabled.

The source includes the official ServiceM8 Addon Kit manifest and native launch function, the responsive chat, a Vercel backend, and a PostgreSQL data store. The OpenAI Responses API and Google Drive adapters are included. Use the fictional cloud demo and test suite to exercise the app independently of those credentials.

## Cloud development

Run these commands in the Codex Cloud workspace or GitHub Actions using Node.js 24.

```bash
npm ci
npm test
npm run test:browser
npm run addon:check
npm run demo
```

The fictional demo binds only to loopback on port 4173. Open `http://127.0.0.1:4173/demo` in a browser running on the same cloud machine. The `as` query parameter selects a fictional leader and `job=2` selects another fictional job. Use `job=company` for the general assistant. Browser tests use the cloud Chromium at `/usr/bin/chromium` by default. Set `CHROMIUM_PATH=bundled` to use the Chromium installed by Playwright.

## Project records

- [Implementation tracker](docs/implementation-tracker.md)
- [Architecture](docs/architecture.md)
- [Test report](docs/test-report.md)
- [Security and retention](docs/security.md)
- [Private deployment and rollback](docs/deployment.md)

The release manifest requests read scopes. Diary publishing requires a separate approval and OAuth scope. Customer responses, quote drafts, job updates and follow-ups are prepared as text for human review.
