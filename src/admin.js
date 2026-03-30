const { Markup } = require('telegraf');
const {
  getStats, getAllUsers, getAllConfig, getConfig, setConfig,
  banUser, unbanUser, setUserRateLimit, clearHistory,
  getRecentConversations, getUser,
} = require('./db');
const { getModel } = require('./ai');

const ADMIN_ID = process.env.ADMIN_TELEGRAM_ID;

function isAdmin(userId) {
  return String(userId) === String(ADMIN_ID);
}

// ── Admin main menu ───────────────────────────────────────────────────────────
function adminMainMenu() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('📊 Stats', 'admin:stats'), Markup.button.callback('👥 Users', 'admin:users')],
    [Markup.button.callback('⚙️ Config', 'admin:config'), Markup.button.callback('💬 Recent Chats', 'admin:chats')],
    [Markup.button.callback('🔧 Maintenance', 'admin:maintenance'), Markup.button.callback('🤖 Model', 'admin:model')],
    [Markup.button.callback('⏱ Rate Limits', 'admin:ratelimit'), Markup.button.callback('🚫 Bans', 'admin:bans')],
    [Markup.button.callback('🔴 Kill Switch', 'admin:killswitch')],
  ]);
}

// ── Register all admin handlers ───────────────────────────────────────────────
function registerAdmin(bot) {
  if (!ADMIN_ID) {
    console.warn('[ADMIN] ADMIN_TELEGRAM_ID not set — admin panel disabled');
    return;
  }

  // /admin command
  bot.command('admin', (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.reply('⛔ Not authorised.');
    return ctx.reply('👑 *Savah AI Admin Panel*\nChoose an option:', {
      parse_mode: 'Markdown',
      ...adminMainMenu(),
    });
  });

  // ── Stats ──────────────────────────────────────────────────────────────────
  bot.action('admin:stats', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const s = getStats();
    const model = getModel();
    const maintenance = getConfig('maintenance_mode') === 'true';
    const botEnabled = getConfig('bot_enabled') !== 'false';
    const rateLimit = getConfig('default_rate_limit');

    await ctx.editMessageText(
      `📊 *Savah AI Stats*\n\n` +
      `👤 Total Users: *${s.totalUsers}*\n` +
      `🚫 Banned: *${s.bannedUsers}*\n` +
      `💬 Total Messages: *${s.totalMessages}*\n` +
      `📅 Messages Today: *${s.todayMessages}*\n` +
      `🟢 Active Today: *${s.activeToday}*\n\n` +
      `🤖 Model: \`${model}\`\n` +
      `⏱ Rate Limit: *${rateLimit} msg/hr*\n` +
      `🔧 Maintenance: *${maintenance ? 'ON 🔴' : 'OFF 🟢'}*\n` +
      `🤖 Bot: *${botEnabled ? 'ENABLED 🟢' : 'DISABLED 🔴'}*`,
      { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]) }
    );
  });

  // ── Users ──────────────────────────────────────────────────────────────────
  bot.action('admin:users', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const users = getAllUsers().slice(0, 15);
    const lines = users.map(u => {
      const name = u.first_name || u.username || u.user_id;
      const banned = u.is_banned ? ' 🚫' : '';
      const rl = u.custom_rate_limit ? ` (${u.custom_rate_limit}/hr)` : '';
      return `• ${name}${banned}${rl} — \`${u.user_id}\``;
    }).join('\n');

    await ctx.editMessageText(
      `👥 *Recent Users* (last 15)\n\n${lines || 'No users yet.'}\n\n` +
      `_Use /ban <id> or /unban <id> for quick actions_`,
      { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]) }
    );
  });

  // ── Bans ───────────────────────────────────────────────────────────────────
  bot.action('admin:bans', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      `🚫 *Ban Management*\n\n` +
      `*Commands:*\n` +
      `• /ban <user_id> <reason>\n` +
      `• /unban <user_id>\n\n` +
      `_Get user IDs from the Users list_`,
      { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]) }
    );
  });

  // ── Config ─────────────────────────────────────────────────────────────────
  bot.action('admin:config', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const configs = getAllConfig();
    const lines = configs.map(c => `• \`${c.key}\` = \`${c.value}\``).join('\n');

    await ctx.editMessageText(
      `⚙️ *Current Config*\n\n${lines}\n\n_Use /setconfig <key> <value> to change_`,
      { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]) }
    );
  });

  // ── Recent chats ───────────────────────────────────────────────────────────
  bot.action('admin:chats', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const convos = getRecentConversations(10);
    const lines = convos.map(c => {
      const name = c.first_name || c.username || c.user_id;
      const preview = c.content.substring(0, 60).replace(/\n/g, ' ');
      return `[${c.role}] ${name}: ${preview}...`;
    }).join('\n\n');

    await ctx.editMessageText(
      `💬 *Recent Conversations*\n\n${lines || 'No conversations yet.'}`,
      { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]) }
    );
  });

  // ── Maintenance toggle ─────────────────────────────────────────────────────
  bot.action('admin:maintenance', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const current = getConfig('maintenance_mode') === 'true';
    await ctx.editMessageText(
      `🔧 *Maintenance Mode*\n\nCurrent: *${current ? 'ON 🔴' : 'OFF 🟢'}*\n\nToggle maintenance mode:`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback('🟢 Turn OFF', 'admin:maintenance:off'),
            Markup.button.callback('🔴 Turn ON', 'admin:maintenance:on'),
          ],
          [Markup.button.callback('◀️ Back', 'admin:main')],
        ]),
      }
    );
  });

  bot.action('admin:maintenance:on', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    setConfig('maintenance_mode', 'true');
    await ctx.answerCbQuery('🔴 Maintenance ON');
    await ctx.editMessageText('🔧 *Maintenance mode is now ON.*\nUsers will see the maintenance message.', {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]),
    });
  });

  bot.action('admin:maintenance:off', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    setConfig('maintenance_mode', 'false');
    await ctx.answerCbQuery('🟢 Maintenance OFF');
    await ctx.editMessageText('✅ *Maintenance mode is now OFF.*\nBot is back for everyone.', {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]),
    });
  });

  // ── Kill switch ────────────────────────────────────────────────────────────
  bot.action('admin:killswitch', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const enabled = getConfig('bot_enabled') !== 'false';
    await ctx.editMessageText(
      `🔴 *Kill Switch*\n\nBot is currently: *${enabled ? 'ENABLED 🟢' : 'DISABLED 🔴'}*\n\nWhen disabled, ALL users get a "bot offline" message.`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback('🟢 Enable Bot', 'admin:bot:on'),
            Markup.button.callback('🔴 Disable Bot', 'admin:bot:off'),
          ],
          [Markup.button.callback('◀️ Back', 'admin:main')],
        ]),
      }
    );
  });

  bot.action('admin:bot:on', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    setConfig('bot_enabled', 'true');
    await ctx.answerCbQuery('🟢 Bot enabled');
    await ctx.editMessageText('✅ *Bot is now ENABLED.*', { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]) });
  });

  bot.action('admin:bot:off', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    setConfig('bot_enabled', 'false');
    await ctx.answerCbQuery('🔴 Bot disabled');
    await ctx.editMessageText('🔴 *Bot is now DISABLED.*\nAll users will see "bot offline".', { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]) });
  });

  // ── Model switcher ─────────────────────────────────────────────────────────
  bot.action('admin:model', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const current = getModel();
    await ctx.editMessageText(
      `🤖 *Model Switcher*\n\nCurrent: \`${current}\`\n\nQuick switch:`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('⚡ Auto (Free)', 'admin:model:auto')],
          [Markup.button.callback('🌟 Gemini 2.5 Flash (Free)', 'admin:model:gemini25')],
          [Markup.button.callback('🦙 Llama 4 Maverick (Free)', 'admin:model:llama4')],
          [Markup.button.callback('🐬 DeepSeek V3 (Free)', 'admin:model:deepseek')],
          [Markup.button.callback('◀️ Back', 'admin:main')],
        ]),
      }
    );
  });

  const modelMap = {
    'admin:model:auto':      'openrouter/auto',
    'admin:model:gemini25':  'google/gemini-2.5-flash-preview:free',
    'admin:model:llama4':    'meta-llama/llama-4-maverick:free',
    'admin:model:deepseek':  'deepseek/deepseek-chat-v3-0324:free',
  };

  for (const [action, model] of Object.entries(modelMap)) {
    bot.action(action, async (ctx) => {
      if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
      setConfig('current_model', model);
      await ctx.answerCbQuery(`✅ Switched to ${model}`);
      await ctx.editMessageText(`✅ *Model updated!*\n\nNow using: \`${model}\``, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]),
      });
    });
  }

  // ── Rate limit panel ───────────────────────────────────────────────────────
  bot.action('admin:ratelimit', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    const current = getConfig('default_rate_limit');
    await ctx.editMessageText(
      `⏱ *Rate Limits*\n\nGlobal default: *${current} messages/hour*\n\n*Set global limit:*`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [
            Markup.button.callback('10/hr', 'admin:rl:10'),
            Markup.button.callback('20/hr', 'admin:rl:20'),
            Markup.button.callback('30/hr', 'admin:rl:30'),
            Markup.button.callback('50/hr', 'admin:rl:50'),
          ],
          [Markup.button.callback('Unlimited', 'admin:rl:9999')],
          [Markup.button.callback('◀️ Back', 'admin:main')],
        ]),
      }
    );
  });

  for (const n of [10, 20, 30, 50, 9999]) {
    bot.action(`admin:rl:${n}`, async (ctx) => {
      if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
      setConfig('default_rate_limit', String(n));
      const label = n === 9999 ? 'Unlimited' : `${n}/hr`;
      await ctx.answerCbQuery(`✅ Set to ${label}`);
      await ctx.editMessageText(`✅ *Global rate limit set to ${label}*`, {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Back', 'admin:main')]]),
      });
    });
  }

  // ── Back to main ───────────────────────────────────────────────────────────
  bot.action('admin:main', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery('⛔ Not authorised');
    await ctx.answerCbQuery();
    await ctx.editMessageText('👑 *Savah AI Admin Panel*\nChoose an option:', {
      parse_mode: 'Markdown',
      ...adminMainMenu(),
    });
  });

  // ── Text commands for speed ────────────────────────────────────────────────
  bot.command('ban', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const parts = ctx.message.text.split(' ');
    const targetId = parts[1];
    const reason = parts.slice(2).join(' ') || 'No reason given';
    if (!targetId) return ctx.reply('Usage: /ban <user_id> <reason>');
    banUser(targetId, reason);
    await ctx.reply(`✅ User \`${targetId}\` banned.\nReason: ${reason}`, { parse_mode: 'Markdown' });
  });

  bot.command('unban', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const targetId = ctx.message.text.split(' ')[1];
    if (!targetId) return ctx.reply('Usage: /unban <user_id>');
    unbanUser(targetId);
    await ctx.reply(`✅ User \`${targetId}\` unbanned.`, { parse_mode: 'Markdown' });
  });

  bot.command('setlimit', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const parts = ctx.message.text.split(' ');
    const targetId = parts[1];
    const limit = parseInt(parts[2]);
    if (!targetId || isNaN(limit)) return ctx.reply('Usage: /setlimit <user_id> <messages_per_hour>');
    setUserRateLimit(targetId, limit);
    await ctx.reply(`✅ Rate limit for \`${targetId}\` set to *${limit}/hr*`, { parse_mode: 'Markdown' });
  });

  bot.command('resetmemory', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const targetId = ctx.message.text.split(' ')[1];
    if (!targetId) return ctx.reply('Usage: /resetmemory <user_id>');
    clearHistory(targetId);
    await ctx.reply(`✅ Memory cleared for user \`${targetId}\``, { parse_mode: 'Markdown' });
  });

  bot.command('setconfig', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const parts = ctx.message.text.split(' ');
    const key = parts[1];
    const value = parts.slice(2).join(' ');
    if (!key || !value) return ctx.reply('Usage: /setconfig <key> <value>');
    const { setConfig } = require('./db');
    setConfig(key, value);
    await ctx.reply(`✅ Config updated: \`${key}\` = \`${value}\``, { parse_mode: 'Markdown' });
  });

  bot.command('broadcast', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const message = ctx.message.text.replace('/broadcast', '').trim();
    if (!message) return ctx.reply('Usage: /broadcast <message>');
    const { getAllUsers } = require('./db');
    const users = getAllUsers().filter(u => !u.is_banned);
    let sent = 0, failed = 0;
    await ctx.reply(`📡 Broadcasting to ${users.length} users...`);
    for (const user of users) {
      try {
        await ctx.telegram.sendMessage(user.user_id, `📢 *Savah AI Update*\n\n${message}`, { parse_mode: 'Markdown' });
        sent++;
        await new Promise(r => setTimeout(r, 50)); // Rate limit Telegram sends
      } catch (_) { failed++; }
    }
    await ctx.reply(`✅ Broadcast done: ${sent} sent, ${failed} failed.`);
  });

  bot.command('userinfo', async (ctx) => {
    if (!isAdmin(ctx.from.id)) return;
    const targetId = ctx.message.text.split(' ')[1];
    if (!targetId) return ctx.reply('Usage: /userinfo <user_id>');
    const user = getUser(targetId);
    if (!user) return ctx.reply('User not found.');
    await ctx.replyWithMarkdown(
      `👤 *User Info*\n\n` +
      `ID: \`${user.user_id}\`\n` +
      `Name: ${user.first_name || 'N/A'}\n` +
      `Username: @${user.username || 'N/A'}\n` +
      `Language: ${user.language}\n` +
      `Messages: ${user.message_count}\n` +
      `Banned: ${user.is_banned ? `Yes — ${user.ban_reason}` : 'No'}\n` +
      `Rate limit: ${user.custom_rate_limit ?? 'default'}/hr\n` +
      `Joined: ${new Date(user.created_at * 1000).toDateString()}`
    );
  });

  console.log(`[ADMIN] Panel registered for ID: ${ADMIN_ID}`);
}

module.exports = { registerAdmin, isAdmin };
