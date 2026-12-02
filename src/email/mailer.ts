import net from "node:net";
import tls from "node:tls";
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";

/** Single outbound email. `to` must be a deliverable address. */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface Mailer {
  /** Sends (or logs when no SMTP transport is configured). Always records to outbox. */
  send(msg: EmailMessage): Promise<void>;
  /** In-memory audit trail (dev log + test/preprod inspection, capped). */
  outbox: EmailMessage[];
}

export interface MailerConfig {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  smtpSecure: boolean;
  smtpFrom: string;
}

interface Logger {
  info(obj: unknown, msg?: string): void;
  warn(obj: unknown, msg?: string): void;
  error(obj: unknown, msg?: string): void;
}

const OUTBOX_CAP = 1000;

/** Minimal RFC-5322 email check (good enough for login claims + dev stub). */
export function isValidEmail(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const t = value.trim();
  if (t.length < 3 || t.length > 254 || t.includes(" ")) return false;
  const at = t.indexOf("@");
  if (at <= 0 || at !== t.lastIndexOf("@") || at === t.length - 1) return false;
  const domain = t.slice(at + 1);
  return domain.includes(".") && !domain.startsWith(".") && !domain.endsWith(".");
}

export function normalizeEmail(value: unknown): string | null {
  if (!isValidEmail(value)) return null;
  return (value as string).trim();
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Publish ("draw is done, come see your giftee") email content. Caller sets `to`. */
export function buildPublishEmail(args: {
  eventId: string;
  eventName: string;
  budgetAmount: number;
  budgetCurrency: string;
  recipientDisplayName: string | null;
  appOrigin: string;
}): Omit<EmailMessage, "to"> {
  const { eventId, eventName, budgetAmount, budgetCurrency, recipientDisplayName, appOrigin } =
    args;
  const origin = appOrigin.replace(/\/+$/, "");
  const link = `${origin}/event.html?id=${encodeURIComponent(eventId)}`;
  const hello = recipientDisplayName ? `Hi ${recipientDisplayName},` : "Hi,";
  const subject = `🎄 Secret Santa: "${eventName}" is drawn!`;
  const text =
    `${hello}\n\n` +
    `The draw for "${eventName}" is done. ` +
    `Your giftee is waiting — open the event to reveal who you are gifting ` +
    `(budget: ${budgetAmount} ${budgetCurrency}).\n\n` +
    `${link}\n\n` +
    `Please keep it secret — the organiser cannot see assignments either.\n\n` +
    `Happy gifting! 🎁`;
  const html =
    `<p>${escapeHtml(hello)}</p>` +
    `<p>The draw for <strong>${escapeHtml(eventName)}</strong> is done. ` +
    `Your giftee is waiting — <a href="${escapeHtml(link)}">open the event</a> ` +
    `to reveal who you are gifting (budget: ${escapeHtml(String(budgetAmount))} ${escapeHtml(budgetCurrency)}).</p>` +
    `<p>Please keep it secret — the organiser cannot see assignments either.</p>` +
    `<p>Happy gifting! 🎁</p>`;
  return { subject, text, html };
}

/** Extract the bare address from `Name <addr>` or a raw address (for SMTP envelope). */
export function envelopeAddress(from: string): string {
  const m = from.match(/<([^<>]+)>/);
  const addr = (m ? m[1] : from).trim();
  return addr;
}

// ── Minimal SMTP transport (zero deps) ──────────────────────────────────────
// Speaks: EHLO → (STARTTLS) → AUTH LOGIN → MAIL/RCPT/DATA/QUIT. Only used when
// SMTP_HOST is configured (prod). Dev/test stay on the log transport below.

export interface SmtpSendOptions {
  host: string;
  port: number;
  user: string;
  pass: string;
  secure: boolean;
  from: string;
  timeoutMs?: number;
}

function readResponse(
  socket: net.Socket,
  buffer: { data: string },
  timeoutMs: number,
): Promise<{ code: number; lines: string[] }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("smtp timeout"));
    }, timeoutMs);
    const onData = (chunk: Buffer) => {
      buffer.data += chunk.toString("utf8");
      const lines = buffer.data.split("\r\n");
      // Last element is the incomplete tail; complete lines end with a `250 ` final line.
      const complete: string[] = [];
      let done = false;
      let code = 0;
      for (const line of lines.slice(0, -1)) {
        complete.push(line);
        const m = line.match(/^(\d{3})([ -])/);
        if (m && m[2] === " ") {
          done = true;
          code = Number(m[1]);
        }
      }
      if (done) {
        buffer.data = lines[lines.length - 1];
        cleanup();
        resolve({ code, lines: complete });
      }
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error("smtp connection closed"));
    };
    function cleanup() {
      clearTimeout(timer);
      socket.off("data", onData);
      socket.off("error", onError);
      socket.off("close", onClose);
    }
    socket.on("data", onData);
    socket.on("error", onError);
    socket.on("close", onClose);
  });
}

async function smtpCommand(
  socket: net.Socket,
  buffer: { data: string },
  cmd: string,
  expect: number[],
  timeoutMs: number,
): Promise<string[]> {
  socket.write(cmd + "\r\n");
  const res = await readResponse(socket, buffer, timeoutMs);
  if (!expect.includes(res.code)) {
    throw new Error(`smtp: "${cmd.split(" ")[0]}" got ${res.code} (${res.lines.join(" | ")})`);
  }
  return res.lines;
}

function dotStuff(body: string): string {
  return body
    .split("\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
}

/** Sends one message via SMTP. Throws on protocol/network failure. Exported for tests. */
export async function sendViaSmtp(opts: SmtpSendOptions, msg: EmailMessage): Promise<void> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  const from = envelopeAddress(opts.from);
  let socket: net.Socket = opts.secure
    ? tls.connect({ host: opts.host, port: opts.port, servername: opts.host })
    : net.connect({ host: opts.host, port: opts.port });
  const buffer = { data: "" };
  const pending = readResponse(socket, buffer, timeoutMs);
  const greet = await pending;
  if (greet.code !== 220) {
    socket.destroy();
    throw new Error(`smtp: greeting got ${greet.code}`);
  }
  const write = (cmd: string, expect: number[]) =>
    smtpCommand(socket, buffer, cmd, expect, timeoutMs);

  let lines = await write(`EHLO localhost`, [250]);
  const supportsStartTls = lines.some((l) => l.toUpperCase().includes("STARTTLS"));
  if (!opts.secure && supportsStartTls) {
    await write(`STARTTLS`, [220]);
    socket = tls.connect({ socket, servername: opts.host });
    // New buffer for the upgraded socket; old listeners were cleaned per-command.
    buffer.data = "";
    const upgraded = readResponse(socket, buffer, timeoutMs);
    // TLS handshake produces no SMTP greeting; re-EHLO directly.
    void upgraded;
    lines = await write(`EHLO localhost`, [250]);
  }
  const supportsAuth = lines.some((l) => l.toUpperCase().includes("AUTH"));
  if (opts.user && supportsAuth) {
    await write(`AUTH LOGIN`, [334]);
    socket.write(Buffer.from(opts.user, "utf8").toString("base64") + "\r\n");
    const u = await readResponse(socket, buffer, timeoutMs);
    if (u.code !== 334) throw new Error(`smtp: AUTH user got ${u.code}`);
    socket.write(Buffer.from(opts.pass, "utf8").toString("base64") + "\r\n");
    const p = await readResponse(socket, buffer, timeoutMs);
    if (p.code !== 235) throw new Error(`smtp: AUTH pass got ${p.code}`);
  }
  await write(`MAIL FROM:<${from}>`, [250]);
  await write(`RCPT TO:<${msg.to}>`, [250, 251]);
  await write(`DATA`, [354]);
  const date = new Date().toUTCString();
  const headers =
    `From: ${opts.from}\r\n` +
    `To: ${msg.to}\r\n` +
    `Subject: ${msg.subject}\r\n` +
    `Date: ${date}\r\n` +
    `Message-ID: <${randomUUID()}@secret-santa>\r\n` +
    `MIME-Version: 1.0\r\n` +
    (msg.html
      ? `Content-Type: multipart/alternative; boundary="santa-boundary"\r\n` +
        `\r\n--santa-boundary\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n` +
        `${dotStuff(msg.text)}\r\n--santa-boundary\r\nContent-Type: text/html; charset=utf-8\r\n\r\n` +
        `${dotStuff(msg.html)}\r\n--santa-boundary--`
      : `Content-Type: text/plain; charset=utf-8\r\n\r\n${dotStuff(msg.text)}`);
  socket.write(headers + "\r\n.\r\n");
  const dataRes = await readResponse(socket, buffer, timeoutMs);
  if (dataRes.code !== 250) {
    socket.destroy();
    throw new Error(`smtp: DATA got ${dataRes.code}`);
  }
  try {
    await write(`QUIT`, [221]);
  } finally {
    socket.destroy();
  }
}

/** Creates the app mailer: real SMTP when SMTP_HOST is set, log transport otherwise. */
export function createMailer(config: MailerConfig, log?: Logger): Mailer {
  const outbox: EmailMessage[] = [];
  const push = (msg: EmailMessage) => {
    outbox.push(msg);
    if (outbox.length > OUTBOX_CAP) outbox.splice(0, outbox.length - OUTBOX_CAP);
  };
  return {
    outbox,
    async send(msg: EmailMessage): Promise<void> {
      push(msg);
      if (!config.smtpHost) {
        log?.info(
          { to: msg.to, subject: msg.subject },
          "email.log_transport: recorded to outbox (SMTP_HOST unset)",
        );
        return;
      }
      await sendViaSmtp(
        {
          host: config.smtpHost,
          port: config.smtpPort,
          user: config.smtpUser,
          pass: config.smtpPass,
          secure: config.smtpSecure,
          from: config.smtpFrom,
        },
        msg,
      );
      log?.info({ to: msg.to, subject: msg.subject }, "email.smtp_sent");
    },
  };
}

export interface PublishNotifySummary {
  attempted: number;
  sent: number;
  skipped: number;
  failed: number;
}

interface ParticipantRow {
  user_id: string;
  display_name: string | null;
  email: string | null;
}

/**
 * Sends the publish email to every participant with a valid email address and
 * records the outcome in `event_notifications` (sent/skipped/failed).
 * Never throws for per-recipient failures; throws only if the event is missing
 * or the audit insert itself fails.
 */
export async function sendPublishNotifications(
  sqlite: Database.Database,
  mailer: Mailer,
  eventId: string,
  opts: { appOrigin: string; log?: Logger },
): Promise<PublishNotifySummary> {
  const ev = sqlite
    .prepare(`SELECT id, name, budget_amount, budget_currency FROM events WHERE id = ?`)
    .get(eventId) as
    { id: string; name: string; budget_amount: number; budget_currency: string } | undefined;
  if (!ev) throw new Error("event not found");
  const rows = sqlite
    .prepare(
      `SELECT p.user_id AS user_id, u.display_name AS display_name, u.email AS email
       FROM event_participants p LEFT JOIN users u ON u.id = p.user_id
       WHERE p.event_id = ? ORDER BY p.created_at`,
    )
    .all(eventId) as ParticipantRow[];
  const summary: PublishNotifySummary = { attempted: 0, sent: 0, skipped: 0, failed: 0 };
  const insert = sqlite.prepare(
    `INSERT INTO event_notifications (id, event_id, user_id, type, status, recipient_email, created_at)
     VALUES (?, ?, ?, 'publish', ?, ?, ?)`,
  );
  const now = Date.now();
  for (const r of rows) {
    summary.attempted += 1;
    const email = normalizeEmail(r.email);
    if (!email) {
      summary.skipped += 1;
      insert.run(randomUUID(), eventId, r.user_id, "skipped", null, now);
      opts.log?.info({ eventId, userId: r.user_id }, "email.publish_skipped_no_address");
      continue;
    }
    const content = buildPublishEmail({
      eventId,
      eventName: ev.name,
      budgetAmount: ev.budget_amount,
      budgetCurrency: ev.budget_currency,
      recipientDisplayName: r.display_name,
      appOrigin: opts.appOrigin,
    });
    try {
      await mailer.send({ to: email, ...content });
      summary.sent += 1;
      insert.run(randomUUID(), eventId, r.user_id, "sent", email, now);
    } catch (err) {
      summary.failed += 1;
      insert.run(randomUUID(), eventId, r.user_id, "failed", email, now);
      opts.log?.error({ err, eventId, userId: r.user_id }, "email.publish_failed");
    }
  }
  opts.log?.info({ eventId, ...summary }, "email.publish_summary");
  return summary;
}
