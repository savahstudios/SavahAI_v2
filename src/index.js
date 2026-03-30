require('dotenv').config();

const { Telegraf, Markup } = require('telegraf');
const axios = require('axios');
const { chat, analyzeImage, transcribeVoice, webSearch } = require('./ai');
const {
  upsertUser, getUser, getHistory, addMessage, clearHistory,
  checkRateLimit, getRateLimitStatus, getConfig, setUserLanguage,
} = require('./db');
const { registerAdmin, isAdmin } = require('./admin');

// ── Validate env ──────────────────────────────────────────────────────────────
if (!process.env.TELEGRAM_BOT_TOKEN) { console.error('[FATAL] TELEGRAM_BOT_TOKEN not set'); process.exit(1); }
if (!process.env.OPENROUTER_API_KEY)  { console.error('[FATAL] OPENROUTER_API_KEY not set');  process.exit(1); }
if (!process.env.ADMIN_TELEGRAM_ID)   console.warn('[WARN] ADMIN_TELEGRAM_ID not set — admin panel disabled');

const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);

// ── Keyboards ─────────────────────────────────────────────────────────────────
const MAIN_KEYBOARD = Markup.keyboard([
  ['🆕 New Chat', '💡 Ask Anything'],
  ['🛠 Help with Code', '✍️ Write Something'],
  ['📋 Make a Plan', '🌐 Web Search'],
  ['🌍 Translate Text', '😄 Tell Me a Joke'],
  ['⚙️ My Settings', 'ℹ️ About Savah AI'],
]).resize();

// ── Guards ────────────────────────────────────────────────────────────────────
function isBotEnabled() { return getConfig('bot_enabled') !== 'false'; }
function isMaintenanceMode() { return getConfig('maintenance_mode') === 'true'; }

async function guardMiddleware(ctx, next) {
  // Always allow admin through
  if (isAdmin(ctx.from?.id)) return next();

  if (!isBotEnabled()) {
    return ctx.reply('🔴 Savah AI is currently offline. Check back soon!');
  }
  if (isMaintenanceMode()) {
    const msg = getConfig('maintenance_message') || '🔧 Under maintenance. Be back soon!';
    return ctx.reply(msg);
  }

  const user = getUser(ctx.from?.id);
  if (user?.is_banned) {
    return ctx.reply(`🚫 Your access to Savah AI has been restricted.\nReason: ${user.ban_reason || 'Contact @savahvfx for help.'}`);
  }

  return next();
}

bot.use(guardMiddleware);

// ── Helpers ───────────────────────────────────────────────────────────────────
async function withTyping(ctx, fn) {
  let active = true;
  (async () => { while (active) { try { await ctx.sendChatAction('typing'); } catch (_) {} await new Promise(r => setTimeout(r, 4000)); } })();
  try { return await fn(); } finally { active = false; }
}

async function safeReply(ctx, text, extra = {}) {
  try {
    await ctx.replyWithMarkdown(text, { ...MAIN_KEYBOARD, ...extra });
  } catch (_) {
    await ctx.reply(text.replace(/[*`_[\]]/g, ''), { ...MAIN_KEYBOARD, ...extra });
  }
}

function rateLimitMessage(count, limit) {
  return `⏱ *Slow down!* You've used ${count}/${limit} messages this hour.\nYour limit resets at the top of the hour. Come back soon!`;
}

async function handleAI(ctx, userMessage) {
  const userId = ctx.from.id;
  upsertUser(userId, ctx.from.username, ctx.from.first_name);

  const rl = checkRateLimit(userId);
  if (!rl.allowed) return safeReply(ctx, rateLimitMessage(rl.count, rl.limit));

  await withTyping(ctx, async () => {
    try {
      const user = getUser(userId);
      const history = getHistory(userId);
      const reply = await chat(history, userMessage, user?.language || 'auto');
      addMessage(userId, 'user', userMessage);
      addMessage(userId, 'assistant', reply);
      await safeReply(ctx, reply);
    } catch (err) {
      console.error('[AI ERROR]', err.message);
      const isRate = err.message?.includes('429');
      const isTimeout = err.message?.includes('timeout') || err.message?.includes('ETIMEDOUT');
      let msg = '😅 Something went wrong. Please try again!';
      if (isRate) msg = '⏳ AI is busy right now. Try again in a moment!';
      if (isTimeout) msg = '🌐 Connection timed out. Try again!';
      await ctx.reply(msg, MAIN_KEYBOARD);
    }
  });
}

// ── /start ────────────────────────────────────────────────────────────────────
bot.start(async (ctx) => {
  const { id, username, first_name } = ctx.from;
  upsertUser(id, username, first_name);
  const name = first_name || username || 'there';
  console.log(`[START] ${id} (@${username})`);

  await ctx.replyWithMarkdown(
    `👋 Hey *${name}*, welcome to *Savah AI!*\n\n` +
    `I'm your intelligent assistant — I adapt to your style, speak your language, and help you get things done.\n\n` +
    `*What I can do:*\n` +
    `• 💬 Answer any question\n` +
    `• 🖼 Analyze images you send\n` +
    `• 🎤 Transcribe & answer voice messages\n` +
    `• 🌐 Search the web in real time\n` +
    `• 🛠 Write & debug code\n` +
    `• ✍️ Draft anything written\n` +
    `• 🌍 Translate any language\n\n` +
    `Just type, talk, or send a photo — I've got you!`,
    MAIN_KEYBOARD
  );
});

// ── /help ─────────────────────────────────────────────────────────────────────
bot.help(async (ctx) => {
  await ctx.replyWithMarkdown(
    `*Savah AI — Help Guide*\n\n` +
    `*Commands:*\n` +
    `• /start — Welcome\n` +
    `• /help — This guide\n` +
    `• /new — Fresh conversation\n` +
    `• /about — About Savah AI\n` +
    `• /language — Change reply language\n` +
    `• /settings — Your settings\n` +
    `• /usage — See your message limit\n\n` +
    `*What I understand:*\n` +
    `• 💬 Text messages\n` +
    `• 🖼 Photos (I'll describe & analyze them)\n` +
    `• 🎤 Voice messages (I'll transcribe & reply)\n\n` +
    `*Creator:* @savahvfx`,
    MAIN_KEYBOARD
  );
});

// ── /new ──────────────────────────────────────────────────────────────────────
bot.command('new', async (ctx) => {
  clearHistory(ctx.from.id);
  await ctx.replyWithMarkdown(`🆕 *Fresh start!* Memory cleared.\n\nWhat's on your mind?`, MAIN_KEYBOARD);
});

// ── /about ────────────────────────────────────────────────────────────────────
bot.command('about', async (ctx) => {
  await ctx.replyWithMarkdown(
    `*About Savah AI* 🤖\n\n` +
    `I'm *Savah AI* — built and maintained by *@savahvfx*.\n\n` +
    `I adapt to whoever I'm talking to — casual, professional, or playful. I speak your language and help with anything.\n\n` +
    `Built with ❤️ by @savahvfx`,
    MAIN_KEYBOARD
  );
});

// ── /usage ────────────────────────────────────────────────────────────────────
bot.command('usage', async (ctx) => {
  const { count, limit } = getRateLimitStatus(ctx.from.id);
  const remaining = Math.max(0, limit - count);
  await ctx.replyWithMarkdown(
    `⏱ *Your Usage This Hour*\n\n` +
    `Used: *${count}/${limit}* messages\n` +
    `Remaining: *${remaining}*\n\n` +
    `_Resets at the top of every hour_`,
    MAIN_KEYBOARD
  );
});

// ── /settings ────────────────────────────────────────────────────────────────
bot.command('settings', async (ctx) => {
  const user = getUser(ctx.from.id);
  const lang = user?.language || 'auto';
  await ctx.replyWithMarkdown(
    `⚙️ *Your Settings*\n\n` +
    `Language: *${lang === 'auto' ? 'Auto-detect' : lang}*\n\n` +
    `*Change language:* /language <code>\n` +
    `Examples: \`en\`, \`ar\`, \`fr\`, \`es\`, \`de\`, \`zh\`, \`auto\``,
    MAIN_KEYBOARD
  );
});

// ── /language ────────────────────────────────────────────────────────────────
bot.command('language', async (ctx) => {
  const lang = ctx.message.text.split(' ')[1]?.toLowerCase();
  if (!lang) {
    return ctx.replyWithMarkdown(
      `🌍 *Set Your Language*\n\nUsage: /language <code>\n\nExamples:\n• /language en — English\n• /language ar — Arabic\n• /language fr — French\n• /language es — Spanish\n• /language auto — Auto-detect`,
      MAIN_KEYBOARD
    );
  }
  upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
  setUserLanguage(ctx.from.id, lang);
  const label = lang === 'auto' ? 'Auto-detect' : lang.toUpperCase();
  await ctx.replyWithMarkdown(`✅ Language set to *${label}*. I'll reply in that language from now on.`, MAIN_KEYBOARD);
});

// ── Button handlers ───────────────────────────────────────────────────────────
bot.hears('🆕 New Chat', async (ctx) => {
  clearHistory(ctx.from.id);
  await ctx.replyWithMarkdown(`🆕 *Fresh start!* Memory cleared.\n\nWhat would you like to talk about?`, MAIN_KEYBOARD);
});

bot.hears('ℹ️ About Savah AI', async (ctx) => {
  await ctx.replyWithMarkdown(
    `*About Savah AI* 🤖\n\nBuilt and maintained by *@savahvfx*.\n\nI adapt to your style, speak your language, and help with anything.\n\nBuilt with ❤️ by @savahvfx`,
    MAIN_KEYBOARD
  );
});

bot.hears('⚙️ My Settings', async (ctx) => {
  const user = getUser(ctx.from.id);
  const lang = user?.language || 'auto';
  const { count, limit } = getRateLimitStatus(ctx.from.id);
  await ctx.replyWithMarkdown(
    `⚙️ *Your Settings*\n\n` +
    `Language: *${lang === 'auto' ? 'Auto-detect' : lang}*\n` +
    `Usage: *${count}/${limit}* messages this hour\n\n` +
    `• /language <code> — Change language\n` +
    `• /new — Clear memory`,
    MAIN_KEYBOARD
  );
});

bot.hears('🌐 Web Search', async (ctx) => {
  await ctx.replyWithMarkdown(`🌐 *Web Search*\n\nWhat do you want me to search for? Just type your query!`, MAIN_KEYBOARD);
  // Set a flag via a session-like mechanism using next message
  // Handled by tagging message with "search:" prefix convention
});

const BUTTON_PROMPTS = {
  '💡 Ask Anything':    null, // just open for any question
  '🛠 Help with Code':  `I'm ready to help with code! Tell me:\n• What language or framework?\n• What are you trying to build or fix?\n\nPaste your code or describe the problem.`,
  '✍️ Write Something': `Let's write something! Tell me:\n• What do you need written?\n• Who's it for and what tone?`,
  '📋 Make a Plan':     `Let's build a plan! Tell me:\n• What's the goal?\n• Any deadlines or constraints?`,
  '🌍 Translate Text':  `Send me any text and tell me the target language — I'll translate it!`,
  '😄 Tell Me a Joke':  '__joke__',
};

for (const [label, prompt] of Object.entries(BUTTON_PROMPTS)) {
  if (prompt === '__joke__') {
    bot.hears(label, (ctx) => handleAI(ctx, 'Tell me a great joke!'));
  } else if (prompt === null) {
    bot.hears(label, (ctx) => ctx.replyWithMarkdown(`💡 Go ahead — ask me anything!`, MAIN_KEYBOARD));
  } else {
    bot.hears(label, (ctx) => ctx.replyWithMarkdown(prompt, MAIN_KEYBOARD));
  }
}

// ── Register admin panel ──────────────────────────────────────────────────────
registerAdmin(bot);

// ── Text messages ─────────────────────────────────────────────────────────────
bot.on('text', async (ctx) => {
  const text = ctx.message.text.trim();
  if (!text || text.startsWith('/')) return;

  // Web search trigger
  if (text.toLowerCase().startsWith('search:') || text.toLowerCase().startsWith('search ')) {
    const query = text.replace(/^search[: ]/i, '').trim();
    if (!query) return ctx.reply('What do you want me to search for?', MAIN_KEYBOARD);

    upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
    const rl = checkRateLimit(ctx.from.id);
    if (!rl.allowed) return safeReply(ctx, rateLimitMessage(rl.count, rl.limit));

    return withTyping(ctx, async () => {
      try {
        await ctx.sendChatAction('typing');
        const results = await webSearch(query);
        await safeReply(ctx, `🌐 *Search: "${query}"*\n\n${results}`);
      } catch (err) {
        await ctx.reply(`😅 Search failed: ${err.message}`, MAIN_KEYBOARD);
      }
    });
  }

  await handleAI(ctx, text);
});

// ── Photos ────────────────────────────────────────────────────────────────────
bot.on('photo', async (ctx) => {
  upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
  const rl = checkRateLimit(ctx.from.id);
  if (!rl.allowed) return safeReply(ctx, rateLimitMessage(rl.count, rl.limit));

  const caption = ctx.message.caption || 'Describe this image in detail. What do you see?';

  await withTyping(ctx, async () => {
    try {
      // Get highest-res photo
      const photo = ctx.message.photo[ctx.message.photo.length - 1];
      const fileLink = await ctx.telegram.getFileLink(photo.file_id);
      const imageUrl = fileLink.href;

      const user = getUser(ctx.from.id);
      const reply = await analyzeImage(imageUrl, caption, user?.language || 'auto');

      addMessage(ctx.from.id, 'user', `[Image sent] ${caption}`);
      addMessage(ctx.from.id, 'assistant', reply);

      await safeReply(ctx, reply);
    } catch (err) {
      console.error('[IMAGE ERROR]', err.message);
      await ctx.reply(`😅 Couldn't analyze the image. Try again!\n\n_Error: ${err.message}_`, MAIN_KEYBOARD);
    }
  });
});

// ── Voice messages ────────────────────────────────────────────────────────────
bot.on('voice', async (ctx) => {
  upsertUser(ctx.from.id, ctx.from.username, ctx.from.first_name);
  const rl = checkRateLimit(ctx.from.id);
  if (!rl.allowed) return safeReply(ctx, rateLimitMessage(rl.count, rl.limit));

  await withTyping(ctx, async () => {
    try {
      await ctx.reply('🎤 Transcribing your voice message...', MAIN_KEYBOARD);

      const fileLink = await ctx.telegram.getFileLink(ctx.message.voice.file_id);
      const audioResponse = await axios.get(fileLink.href, { responseType: 'arraybuffer' });
      const audioBuffer = Buffer.from(audioResponse.data);

      const transcription = await transcribeVoice(audioBuffer, 'audio/ogg');
      if (!transcription || !transcription.trim()) {
        return ctx.reply("🎤 I couldn't make out what you said. Try speaking more clearly or type it out!", MAIN_KEYBOARD);
      }

      // Now reply to the transcribed text
      const user = getUser(ctx.from.id);
      const history = getHistory(ctx.from.id);
      const reply = await chat(history, transcription, user?.language || 'auto');

      addMessage(ctx.from.id, 'user', `[Voice] ${transcription}`);
      addMessage(ctx.from.id, 'assistant', reply);

      await safeReply(ctx, `_🎤 You said: "${transcription}"_\n\n${reply}`);
    } catch (err) {
      console.error('[VOICE ERROR]', err.message);
      await ctx.reply(`😅 Couldn't process your voice message.\n\n_Error: ${err.message}_`, MAIN_KEYBOARD);
    }
  });
});

// ── Other media ───────────────────────────────────────────────────────────────
bot.on('document', (ctx) => ctx.reply("📎 I can't read files yet — paste the text content and I'll help!", MAIN_KEYBOARD));
bot.on('sticker',  (ctx) => ctx.reply("😄 Nice sticker! Got something to say or ask?", MAIN_KEYBOARD));
bot.on('video',    (ctx) => ctx.reply("🎥 I can't analyze videos yet — but describe what's in it and I'll help!", MAIN_KEYBOARD));

// ── Graceful shutdown ─────────────────────────────────────────────────────────
process.once('SIGINT',  () => { console.log('[SHUTDOWN] SIGINT');  bot.stop('SIGINT');  });
process.once('SIGTERM', () => { console.log('[SHUTDOWN] SIGTERM'); bot.stop('SIGTERM'); });

// ── Launch ────────────────────────────────────────────────────────────────────
console.log('[BOOT] Starting Savah AI v2...');
bot.launch()
  .then(() => console.log('[READY] Savah AI v2 is live — @savahaibot'))
  .catch((err) => { console.error('[FATAL]', err.message); process.exit(1); });
