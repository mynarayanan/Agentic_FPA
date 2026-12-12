CREATE TABLE "app_session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"created_at" text NOT NULL,
	"last_seen" text NOT NULL,
	"user_agent" text
);
--> statement-breakpoint
CREATE TABLE "app_user" (
	"id" text PRIMARY KEY NOT NULL,
	"display_name" text NOT NULL,
	"role" text NOT NULL,
	"password_hash" text NOT NULL,
	"active" boolean NOT NULL,
	"must_change_password" boolean NOT NULL,
	"failed_attempts" integer NOT NULL,
	"locked_until" text,
	"created_at" text NOT NULL,
	"created_by" text,
	"password_changed_at" text,
	"last_login_at" text
);
--> statement-breakpoint
CREATE TABLE "auth_event" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "auth_event_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"at" text NOT NULL,
	"type" text NOT NULL,
	"user_id" text,
	"actor_id" text,
	"detail" text
);
--> statement-breakpoint
ALTER TABLE "app_session" ADD CONSTRAINT "app_session_user_id_app_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_session_user_idx" ON "app_session" USING btree ("user_id");