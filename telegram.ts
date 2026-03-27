#!/usr/bin/env npx tsx
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'

// --- Config from env --------------------------------------------------------
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN
if (!BOT_TOKEN) {
  process.stderr.write('ERROR: Set TELEGRAM_BOT_TOKEN env variable\n')
  process.exit(1)
}

// Comma-separated list of allowed Telegram user IDs
const ALLOWED_IDS = new Set(
  (process.env.TELEGRAM_ALLOWED_USERS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
)

if (ALLOWED_IDS.size === 0) {
  process.stderr.write('ERROR: Set TELEGRAM_ALLOWED_USERS env variable (comma-separated user IDs)\n')
  process.exit(1)
}

const TG_API = `https://api.telegram.org/bot${BOT_TOKEN}`

// --- Telegram API helpers ---------------------------------------------------
async function tgRequest(method: string, body?: Record<string, unknown>) {
  const res = await fetch(`${TG_API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  return data as { ok: boolean; result: any }
}

async function sendMessage(chatId: string | number, text: string) {
  // Telegram limits messages to 4096 chars — split if needed
  const maxLen = 4096
  for (let i = 0; i < text.length; i += maxLen) {
    await tgRequest('sendMessage', {
      chat_id: chatId,
      text: text.slice(i, i + maxLen),
    })
  }
}

// --- MCP Server setup -------------------------------------------------------
const mcp = new Server(
  { name: 'telegram', version: '0.0.1' },
  {
    capabilities: {
      experimental: {
        'claude/channel': {},
        'claude/channel/permission': {},
      },
      tools: {},
    },
    instructions:
      'Messages arrive as <channel source="telegram" chat_id="..." sender="...">. ' +
      'Reply with the reply tool, passing the chat_id from the tag. ' +
      'Always reply in the same language the user writes in.',
  },
)

// --- Reply tool -------------------------------------------------------------
mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'reply',
      description: 'Send a reply message to Telegram',
      inputSchema: {
        type: 'object' as const,
        properties: {
          chat_id: {
            type: 'string',
            description: 'Telegram chat ID from the channel tag',
          },
          text: {
            type: 'string',
            description: 'Message text to send',
          },
        },
        required: ['chat_id', 'text'],
      },
    },
  ],
}))

mcp.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name === 'reply') {
    const { chat_id, text } = req.params.arguments as {
      chat_id: string
      text: string
    }
    await sendMessage(chat_id, text)
    return { content: [{ type: 'text', text: 'sent' }] }
  }
  throw new Error(`unknown tool: ${req.params.name}`)
})

// --- Permission relay -------------------------------------------------------
const PermissionRequestSchema = z.object({
  method: z.literal('notifications/claude/channel/permission_request'),
  params: z.object({
    request_id: z.string(),
    tool_name: z.string(),
    description: z.string(),
    input_preview: z.string(),
  }),
})

// Track which chat to send permission prompts to (last active chat)
let lastActiveChatId: string | null = null

mcp.setNotificationHandler(PermissionRequestSchema, async ({ params }) => {
  if (!lastActiveChatId) return
  await sendMessage(
    lastActiveChatId,
    `🔐 Claude wants to run ${params.tool_name}:\n${params.description}\n\n` +
      `Reply "yes ${params.request_id}" or "no ${params.request_id}"`,
  )
})

await mcp.connect(new StdioServerTransport())

// --- Telegram long polling --------------------------------------------------
const PERMISSION_REPLY_RE = /^\s*(y|yes|n|no)\s+([a-km-z]{5})\s*$/i
let offset = 0

async function poll() {
  while (true) {
    try {
      const res = await tgRequest('getUpdates', {
        offset,
        timeout: 30,
        allowed_updates: ['message'],
      })

      if (!res.ok || !Array.isArray(res.result)) {
        await sleep(3000)
        continue
      }

      for (const update of res.result) {
        offset = update.update_id + 1
        const msg = update.message
        if (!msg?.text) continue

        const senderId = String(msg.from?.id ?? '')
        const chatId = String(msg.chat.id)
        const senderName =
          msg.from?.username ??
          [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') ??
          senderId

        // Gate on sender
        if (!ALLOWED_IDS.has(senderId)) {
          await sendMessage(chatId, '⛔ You are not authorized to use this bot.')
          continue
        }

        lastActiveChatId = chatId

        // Check for permission verdict
        const m = PERMISSION_REPLY_RE.exec(msg.text)
        if (m) {
          await mcp.notification({
            method: 'notifications/claude/channel/permission' as any,
            params: {
              request_id: m[2].toLowerCase(),
              behavior: m[1].toLowerCase().startsWith('y') ? 'allow' : 'deny',
            },
          })
          await sendMessage(chatId, m[1].toLowerCase().startsWith('y') ? '✅ Allowed' : '❌ Denied')
          continue
        }

        // Forward to Claude
        await mcp.notification({
          method: 'notifications/claude/channel',
          params: {
            content: msg.text,
            meta: { chat_id: chatId, sender: senderName, sender_id: senderId },
          },
        })
      }
    } catch (err: any) {
      process.stderr.write(`Poll error: ${err.message}\n`)
      await sleep(5000)
    }
  }
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

poll()
