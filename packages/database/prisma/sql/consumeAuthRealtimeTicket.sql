-- $1 ticket hash. Deletes the ticket once, only before it expires on the database clock, and returns the session it
-- was issued for (realtime platform plan D-RT3). A used, expired or unknown ticket returns no row.
DELETE FROM "AuthRealtimeTicket"
WHERE "ticketHash" = $1
  AND "expiresAt" > CURRENT_TIMESTAMP
RETURNING "sessionId", "userId";
