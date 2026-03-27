# Telegram Channel for Claude Code

An MCP (Model Context Protocol) server that connects Telegram to Claude Code as a channel. Send messages to your Telegram bot and Claude will respond — directly from your terminal.

## Features

- **Telegram ↔ Claude bridge** — chat with Claude through Telegram via long polling
- **Permission relay** — Claude asks for tool approval through Telegram, you reply yes/no
- **Access control** — only whitelisted Telegram user IDs can interact
- **Auto message splitting** — handles Telegram's 4096 char limit

## Prerequisites

- [Node.js](https://nodejs.org/) 18+
- [Claude Code](https://docs.anthropic.com/en/docs/claude-code) CLI installed
- A Telegram bot token from [@BotFather](https://t.me/BotFather)

## Setup

1. **Clone the repo**

   ```bash
   git clone https://github.com/YOUR_USERNAME/telegram-channel.git
   cd telegram-channel
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Configure the MCP server**

   Copy the example config and fill in your values:

   ```bash
   cp .mcp.json.example .mcp.json
   ```

   Edit `.mcp.json` and replace:
   - `your-bot-token-here` with your bot token from @BotFather
   - `123456789` with your Telegram user ID (get it from [@userinfobot](https://t.me/userinfobot))

4. **Start Claude Code**

   ```bash
   claude
   ```

   Claude Code will automatically pick up the `.mcp.json` config and start the Telegram MCP server.

## Usage

1. Open your Telegram bot and send a message
2. Claude will receive it and respond through the bot
3. When Claude needs permission to run a tool, you'll get a prompt in Telegram — reply `yes <id>` or `no <id>`

## How it works

The server uses the MCP channel protocol:

- **Inbound**: Telegram messages are forwarded to Claude via `notifications/claude/channel`
- **Outbound**: Claude calls the `reply` tool to send messages back
- **Permissions**: Tool approval requests are relayed to Telegram and responses sent back via `notifications/claude/channel/permission`

## Configuration

| Environment Variable | Description |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather |
| `TELEGRAM_ALLOWED_USERS` | Comma-separated list of allowed Telegram user IDs |

## License

MIT
