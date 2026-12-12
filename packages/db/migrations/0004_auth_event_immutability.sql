-- The security event log is append-only, enforced inside the database (same approach as approval_event).
CREATE OR REPLACE FUNCTION auth_event_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'auth_event is append-only: % is not allowed', TG_OP USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER auth_event_no_update_delete BEFORE UPDATE OR DELETE ON auth_event FOR EACH ROW EXECUTE FUNCTION auth_event_immutable();
--> statement-breakpoint
CREATE TRIGGER auth_event_no_truncate BEFORE TRUNCATE ON auth_event FOR EACH STATEMENT EXECUTE FUNCTION auth_event_immutable();
