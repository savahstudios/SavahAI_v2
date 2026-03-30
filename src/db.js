const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.OPENCLAW_STATE_DIR || path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'savah.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    username TEXT,
    first_name TEXT,
    language TEXT DEFAULT 'auto',
    tone TEXT DEFAULT 'auto',
    is_banned INTEGER DEFAULT 0,
    ban_reason TEXT,
    custom_rate_limit INTEGER,
    message_count INTEGER DEFAULT 0,
    created_at INTEGER DEFAULT (strftime('%s','now')),
    updated_at INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE TABLE IF NOT EXISTS rate_limits (
    user_id TEXT NOT NULL,
    window_start INTEGER NOT NULL,
    count INTEGER DEFAULT 0,
    PRIMARY KEY (user_id, window_start)
  );

  CREATE TABLE IF NOT EXISTS admin_config (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER DEFAULT (strftime('%s','now'))
  );

  CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON conversations(user_id);
  CREATE INDEX IF NOT EXISTS idx_conversations_created_at ON conversations(created_at);
`);

// Seed default admin config
const defaults = {
  maintenance_mode: 'false',
  maintenance_message: '🔧 Savah AI is under maintenance. Be back soon!',
  default_rate_limit: '30',
  bot_enabled: 'true',
  current_model: process.env.OPENROUTER_MODEL || 'openrouter/auto',
};
const insertCfg = db.prepare(`INSERT OR IGNORE INTO admin_config (key, value) VALUES (?, ?)`);
for (const [k, v] of Object.entries(defaults)) insertCfg.run(k, v);

const MAX_HISTORY = 20;

// ── Users ─────────────────────────────────────────────────────────────────────
function upsertUser(userId, username, firstName) {
  db.prepare(`
    INSERT INTO users (user_id, username, first_name, updated_at)
    VALUES (?, ?, ?, strftime('%s','now'))
    ON CONFLICT(user_id) DO UPDATE SET
      username = excluded.username,
      first_name = excluded.first_name,
      updated_at = excluded.updated_at,
      message_count = message_count + 1
  `).run(String(userId), username || null, firstName || null);
}

function getUser(userId) {
  return db.prepare('SELECT * FROM users WHERE user_id = ?').get(String(userId));
}

function getAllUsers() {
  return db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
}

function banUser(userId, reason = '') {
  db.prepare('UPDATE users SET is_banned = 1, ban_reason = ? WHERE user_id = ?').run(reason, String(userId));
}

function unbanUser(userId) {
  db.prepare('UPDATE users SET is_banned = 0, ban_reason = NULL WHERE user_id = ?').run(String(userId));
}

function setUserRateLimit(userId, limit) {
  db.prepare('UPDATE users SET custom_rate_limit = ? WHERE user_id = ?').run(Number(limit), String(userId));
}

function setUserLanguage(userId, lang) {
  db.prepare('UPDATE users SET language = ? WHERE user_id = ?').run(lang, String(userId));
}

// ── Conversations ─────────────────────────────────────────────────────────────
function getHistory(userId) {
  return db.prepare(`
    SELECT role, content FROM conversations
    WHERE user_id = ? ORDER BY created_at ASC, id ASC LIMIT ?
  `).all(String(userId), MAX_HISTORY);
}

function addMessage(userId, role, content) {
  db.prepare(`INSERT INTO conversations (user_id, role, content) VALUES (?, ?, ?)`).run(String(userId), role, content);
  db.prepare(`
    DELETE FROM conversations WHERE user_id = ? AND id NOT IN (
      SELECT id FROM conversations WHERE user_id = ?
      ORDER BY created_at DESC, id DESC LIMIT ?
    )
  `).run(String(userId), String(userId), MAX_HISTORY);
}

function clearHistory(userId) {
  db.prepare('DELETE FROM conversations WHERE user_id = ?').run(String(userId));
}

function getRecentConversations(limit = 20) {
  return db.prepare(`
    SELECT c.user_id, u.username, u.first_name, c.role, c.content, c.created_at
    FROM conversations c LEFT JOIN users u ON c.user_id = u.user_id
    ORDER BY c.created_at DESC LIMIT ?
  `).all(limit);
}

// ── Rate limiting ─────────────────────────────────────────────────────────────
function checkRateLimit(userId) {
  const user = getUser(userId);
  const defaultLimit = parseInt(getConfig('default_rate_limit') || '30');
  const limit = user?.custom_rate_limit ?? defaultLimit;
  const windowStart = Math.floor(Date.now() / 3600000);

  const row = db.prepare('SELECT count FROM rate_limits WHERE user_id = ? AND window_start = ?')
    .get(String(userId), windowStart);

  if (!row) {
    db.prepare('INSERT OR REPLACE INTO rate_limits (user_id, window_start, count) VALUES (?, ?, 1)')
      .run(String(userId), windowStart);
    return { allowed: true, count: 1, limit };
  }
  if (row.count >= limit) return { allowed: false, count: row.count, limit };

  db.prepare('UPDATE rate_limits SET count = count + 1 WHERE user_id = ? AND window_start = ?')
    .run(String(userId), windowStart);
  db.prepare('DELETE FROM rate_limits WHERE window_start < ?').run(windowStart - 24);

  return { allowed: true, count: row.count + 1, limit };
}

function getRateLimitStatus(userId) {
  const user = getUser(userId);
  const defaultLimit = parseInt(getConfig('default_rate_limit') || '30');
  const limit = user?.custom_rate_limit ?? defaultLimit;
  const windowStart = Math.floor(Date.now() / 3600000);
  const row = db.prepare('SELECT count FROM rate_limits WHERE user_id = ? AND window_start = ?')
    .get(String(userId), windowStart);
  return { count: row?.count || 0, limit };
}

// ── Admin config ──────────────────────────────────────────────────────────────
function getConfig(key) {
  return db.prepare('SELECT value FROM admin_config WHERE key = ?').get(key)?.value;
}

function setConfig(key, value) {
  db.prepare(`
    INSERT INTO admin_config (key, value, updated_at)
    VALUES (?, ?, strftime('%s','now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value));
}

function getAllConfig() {
  return db.prepare('SELECT * FROM admin_config ORDER BY key').all();
}

// ── Stats ─────────────────────────────────────────────────────────────────────
function getStats() {
  const totalUsers    = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  const bannedUsers   = db.prepare('SELECT COUNT(*) as c FROM users WHERE is_banned = 1').get().c;
  const totalMessages = db.prepare('SELECT COUNT(*) as c FROM conversations').get().c;
  const todayMessages = db.prepare(`SELECT COUNT(*) as c FROM conversations WHERE created_at > strftime('%s','now') - 86400`).get().c;
  const activeToday   = db.prepare(`SELECT COUNT(DISTINCT user_id) as c FROM conversations WHERE created_at > strftime('%s','now') - 86400`).get().c;
  return { totalUsers, bannedUsers, totalMessages, todayMessages, activeToday };
}

module.exports = {
  upsertUser, getUser, getAllUsers,
  banUser, unbanUser, setUserRateLimit, setUserLanguage,
  getHistory, addMessage, clearHistory, getRecentConversations,
  checkRateLimit, getRateLimitStatus,
  getConfig, setConfig, getAllConfig,
  getStats,
};
