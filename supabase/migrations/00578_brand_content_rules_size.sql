-- Brand standards (always, never, voice, signatureTerms) live in the same
-- brands.content_rules jsonb as the banned phrases and source rules, so no
-- new column is needed. This only caps the stored value's size as a
-- backstop to the limits the web app validates (30 items of 200 characters
-- per list, a 600 character voice). NOT VALID: schema only, no scan of the
-- existing rows; it checks every new write.
alter table public.brands
  add constraint brands_content_rules_size
  check (content_rules is null or pg_column_size(content_rules) <= 65536) not valid;
