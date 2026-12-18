CREATE TABLE IF NOT EXISTS "shop_products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "school_id" uuid REFERENCES "schools"("id") ON DELETE cascade,
  "level_code" varchar(20),
  "kind" varchar(20) DEFAULT 'COURS' NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "price" integer NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "storage_key" text NOT NULL,
  "file_name" text NOT NULL,
  "mime_type" varchar(60) DEFAULT 'application/pdf' NOT NULL,
  "size_bytes" integer DEFAULT 0 NOT NULL,
  "created_by" uuid REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_products_level" ON "shop_products" USING btree ("level_code","active");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "shop_purchases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "product_id" uuid NOT NULL REFERENCES "shop_products"("id") ON DELETE restrict,
  "student_id" uuid NOT NULL REFERENCES "students"("id") ON DELETE restrict,
  "invoice_id" uuid NOT NULL UNIQUE REFERENCES "invoices"("id") ON DELETE restrict,
  "buyer_user_id" uuid REFERENCES "users"("id") ON DELETE set null,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_purchases_student" ON "shop_purchases" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "shop_purchases_product" ON "shop_purchases" USING btree ("product_id");
