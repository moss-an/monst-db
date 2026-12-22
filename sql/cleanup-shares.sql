DELETE FROM shares
WHERE expires_at <= (strftime('%s', 'now') * 1000);
