ALTER TABLE "notes" ADD COLUMN "client_upload_id" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX "notes_user_client_upload_id_unique" ON "notes" USING btree ("user_id","client_upload_id");