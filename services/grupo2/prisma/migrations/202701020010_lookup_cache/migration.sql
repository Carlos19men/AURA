-- Public metadata only. The key is a hash, so the text a student wrote is never stored here.
CREATE TABLE grupo2.lookup_cache (
  source  text NOT NULL CHECK (source IN ('crossref','openalex')),
  digest  text NOT NULL,
  works   jsonb NOT NULL,
  fetched timestamptz(3) NOT NULL,
  expires timestamptz(3) NOT NULL CHECK (expires > fetched),
  PRIMARY KEY (source,digest)
);
CREATE INDEX lookup_cache_expires_idx ON grupo2.lookup_cache (expires);
