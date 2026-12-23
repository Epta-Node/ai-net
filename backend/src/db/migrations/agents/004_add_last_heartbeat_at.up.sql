ALTER TABLE agents ADD COLUMN lastHeartbeatAt TEXT;

UPDATE agents SET lastHeartbeatAt = lastSeenAt;
