-- Remove any plaintext reset / magic-link secrets persisted before the
-- hash-only fix. Lookups use id = SHA-256(token), so the token column must
-- never hold the raw secret. Overwrite with the hash (id) value.
UPDATE password_resets SET token = id WHERE token != id;
UPDATE magic_links SET token = id WHERE token != id;
