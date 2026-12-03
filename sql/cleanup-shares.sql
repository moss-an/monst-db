DELETE FROM status_shares
WHERE expires_at <= (strftime('%s', 'now') * 1000);
