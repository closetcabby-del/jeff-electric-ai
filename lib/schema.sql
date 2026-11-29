CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY, account text NOT NULL, staff text NOT NULL, job text NOT NULL,
  oauth text NOT NULL, expires timestamptz NOT NULL, ticket boolean NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id text PRIMARY KEY, account text NOT NULL, staff text NOT NULL, job text NOT NULL,
  title text NOT NULL, messages text NOT NULL, changed timestamptz NOT NULL DEFAULT now(),
  revision integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS conversations_owner ON conversations (account,staff,job,changed DESC);
CREATE TABLE IF NOT EXISTS audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, account text NOT NULL, staff text NOT NULL,
  job text NOT NULL, event text NOT NULL, ref text, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settings (
  account text PRIMARY KEY, model text NOT NULL, budget integer CHECK (budget >= 0),
  readonly boolean NOT NULL DEFAULT true, disabled boolean NOT NULL DEFAULT false,
  retention integer NOT NULL DEFAULT 30 CHECK (retention BETWEEN 1 AND 90)
);
-- Existing installations used zero to pause chat. NULL delegates the limit to OpenAI.
ALTER TABLE settings ALTER COLUMN budget DROP NOT NULL;
CREATE TABLE IF NOT EXISTS usage (
  account text NOT NULL, period date NOT NULL, micros bigint NOT NULL, requests integer NOT NULL,
  input_tokens bigint NOT NULL DEFAULT 0, output_tokens bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (account,period)
);
CREATE TABLE IF NOT EXISTS rate_limits (
  account text NOT NULL, staff text NOT NULL, minute_bucket bigint NOT NULL,
  requests integer NOT NULL, PRIMARY KEY(account,staff,minute_bucket)
);
CREATE TABLE IF NOT EXISTS actions (
  id text PRIMARY KEY, account text NOT NULL, staff text NOT NULL, job text NOT NULL,
  state text NOT NULL, expires timestamptz NOT NULL, receipt text,
  fingerprint text NOT NULL, UNIQUE(account,job,fingerprint)
);
CREATE TABLE IF NOT EXISTS price_book_catalog (
  account text PRIMARY KEY REFERENCES settings(account),
  drive_file_id text NOT NULL,
  source_modified timestamptz NOT NULL,
  checked_at timestamptz NOT NULL,
  published_rows jsonb NOT NULL CHECK (jsonb_typeof(published_rows) = 'array' AND jsonb_array_length(published_rows) BETWEEN 1 AND 2000)
);

ALTER TABLE settings ADD COLUMN IF NOT EXISTS quote_writes boolean NOT NULL DEFAULT false;
