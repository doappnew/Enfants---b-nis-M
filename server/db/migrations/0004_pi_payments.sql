CREATE TABLE "pi_payment_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"school_id" uuid NOT NULL,
	"amount_fcfa" integer NOT NULL,
	"rate_fcfa_per_pi" integer NOT NULL,
	"amount_pi" numeric(20, 7) NOT NULL,
	"network" varchar(10) NOT NULL,
	"status" varchar(12) DEFAULT 'CREE' NOT NULL,
	"pi_payment_id" text,
	"txid" text,
	"credited_fcfa" integer,
	"payment_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "pi_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "schools" ADD COLUMN "pi_rate_fcfa" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "pi_username" text;--> statement-breakpoint
ALTER TABLE "pi_payment_intents" ADD CONSTRAINT "pi_payment_intents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pi_payment_intents" ADD CONSTRAINT "pi_payment_intents_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pi_payment_intents" ADD CONSTRAINT "pi_payment_intents_school_id_schools_id_fk" FOREIGN KEY ("school_id") REFERENCES "public"."schools"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pi_payment_intents" ADD CONSTRAINT "pi_payment_intents_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pi_intents_payment_id" ON "pi_payment_intents" USING btree ("pi_payment_id") WHERE "pi_payment_intents"."pi_payment_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "pi_intents_txid" ON "pi_payment_intents" USING btree ("txid") WHERE "pi_payment_intents"."txid" is not null;--> statement-breakpoint
CREATE INDEX "pi_intents_user" ON "pi_payment_intents" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "pi_intents_invoice" ON "pi_payment_intents" USING btree ("invoice_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "users_pi_uid" ON "users" USING btree ("pi_uid") WHERE "users"."pi_uid" is not null;