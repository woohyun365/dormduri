-- @param {String} $1:timeoutMilliseconds
-- Stops each later statement of the current transaction after $1 milliseconds. is_local = true ends the setting
-- with the transaction, so the pooled connection goes back without it.
SELECT set_config('statement_timeout', $1, true) AS "statementTimeout";
