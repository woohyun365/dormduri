-- Attachments of the Socket.IO Postgres adapter (realtime platform plan D-RT5). A broadcast of 8000 bytes or more, or
-- with binary, is written here by the instance that sends it and read by id by the others; its NOTIFY carries only the
-- id. The adapter deletes rows older than 30 seconds every 30 seconds (docs/policies/data-retention.md DR-R22). The
-- column names are the adapter's SQL; the id is a database uuid, so the table adds no sequence. The table is new; no
-- row changes.

-- CreateTable
CREATE TABLE "SocketIoAttachment" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payload" BYTEA NOT NULL,

    CONSTRAINT "SocketIoAttachment_pkey" PRIMARY KEY ("id")
);
