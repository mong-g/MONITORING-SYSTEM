ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK(role IN('admin','employee','concierge','monitor','it'));
-- Accounts managed by IT must not be blocked by a self-service password prompt.
UPDATE users SET must_change=0 WHERE role<>'it';
