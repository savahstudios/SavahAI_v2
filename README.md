# Savah AI 🤖

A smart, adaptive Telegram bot powered by OpenRouter (free tier).  
Built for [@savahaibot](https://t.me/savahaibot) by [@savahvfx](https://t.me/savahvfx).

---

## Deploy to Railway

### Step 1 — Push to GitHub

1. Create a new GitHub repository (can be private)
2. Upload all these files to it

### Step 2 — Deploy on Railway

1. Go to [railway.com](https://railway.com) and sign in
2. Click **New Project → Deploy from GitHub repo**
3. Select your repository
4. Railway will auto-detect the Dockerfile and start building

### Step 3 — Add a Volume (for persistent memory)

1. In your Railway project, click **+ New → Volume**
2. Attach it to your service
3. Set the mount path to `/data`

### Step 4 — Set Environment Variables

In Railway → your service → **Variables**, add:

| Variable | Value |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Your token from @BotFather |
| `OPENROUTER_API_KEY` | Your key from openrouter.ai |
| `OPENROUTER_MODEL` | `google/gemini-2.0-flash-exp:free` |
| `OPENCLAW_STATE_DIR` | `/data` |

### Step 5 — Deploy

Click **Deploy**. That's it. Your bot is live at [@savahaibot](https://t.me/savahaibot).

---

## Features

- 🧠 Conversation memory via SQLite (persists across sessions)
- 🎭 Adaptive tone — casual, professional, or witty based on who's talking
- 🛠 Code help, writing, planning, translation, jokes
- ⌨️ Typing indicator while generating responses
- 📋 Persistent quick-action keyboard buttons
- ♻️ `/new` to clear memory and start fresh
- 💬 Friendly error messages

## Commands

| Command | Action |
|---|---|
| `/start` | Welcome message |
| `/help` | Help guide |
| `/new` | Clear conversation memory |
| `/about` | About Savah AI |

---

Built with [Telegraf](https://telegraf.js.org/) + [OpenRouter](https://openrouter.ai) + SQLite
