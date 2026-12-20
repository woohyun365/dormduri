-- One-time realtime connection tickets (realtime platform plan D-RT3). The auth ticket route writes one row bound to
-- the signed-in session and the socket handshake on any API instance deletes it once before it expires (60 seconds),
-- so a ticket issued by one instance works on another. Only the sha256 hash of the ticket is stored. A ticket goes
-- with its session or account (foreign keys on delete cascade), and expired tickets that were never used go with the
-- auth retention sweep (docs/policies/data-retention.md DR-R12). The table is new; no row changes.

-- CreateTable
CREATE TABLE "AuthRealtimeTicket" (
    "ticketHash" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthRealtimeTicket_pkey" PRIMARY KEY ("ticketHash")
);

-- CreateIndex
CREATE INDEX "AuthRealtimeTicket_expiresAt_idx" ON "AuthRealtimeTicket"("expiresAt");

-- CreateIndex
CREATE INDEX "AuthRealtimeTicket_sessionId_idx" ON "AuthRealtimeTicket"("sessionId");

-- CreateIndex
CREATE INDEX "AuthRealtimeTicket_userId_idx" ON "AuthRealtimeTicket"("userId");

-- AddForeignKey
ALTER TABLE "AuthRealtimeTicket" ADD CONSTRAINT "AuthRealtimeTicket_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AuthSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthRealtimeTicket" ADD CONSTRAINT "AuthRealtimeTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "UserAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
