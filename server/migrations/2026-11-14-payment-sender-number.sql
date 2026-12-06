-- Sender phone number captured with each InstaPay screenshot proof, so the
-- teacher/admin reviewing a transfer can match it to the account it came from.
--
-- Run after `db:migrate:payments` (course proofs) and `db:migrate:room-plans`
-- (room subscription proofs), which create the two tables altered below.
--
--   npm run db:migrate:payment-sender:local
--   npm run db:migrate:payment-sender
--
-- Additive & revertable: existing proofs keep working with sender_number NULL;
-- dropping the columns leaves screenshots and payment rows untouched.

ALTER TABLE payment_proofs ADD COLUMN sender_number TEXT;
ALTER TABLE room_plan_payment_proofs ADD COLUMN sender_number TEXT;
