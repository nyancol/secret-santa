import net from "node:net";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import {
  buildPublishEmail,
  createMailer,
  isValidEmail,
  sendPublishNotifications,
  sendViaSmtp,
} from "../src/email/mailer.js";

function testConfig(extra: Record<string, string> = {}) {
  return loadConfig({
    ...process.env,
    NODE_ENV: "test",
    PORT: "32299",
    APP_ORIGIN: "http://localhost:32299",
    DATABASE_PATH: ":memory:",
    SESSION_SECRET: "test-only-secret-32-chars-minimum!!",
    ...extra,
  } as NodeJS.ProcessEnv);
}

async function boot(extra: Record<string, string> = {}) {
  const { app } = await buildApp({
    config: testConfig({ DEV_LOGIN: "true", ...extra }),
    skipOidcDiscovery: true,
  });
  return app;
}

async function loginAs(app: any, name: string, email?: string) {
  const login = await app.inject({
    method: "POST",
    url: "/api/auth/dev-login",
    payload: email ? { user: name, email } : { user: name },
  });
  expect(login.statusCode).toBe(200);
  const setCookie = login.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : (setCookie as string)).split(";")[0];
  const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie } });
  return { cookie, id: me.json().id as string, email: me.json().email as string | null };
}

describe("email delivery modes", () => {
  it("defaults: log in development, auto otherwise", () => {
    expect(testConfig({ NODE_ENV: "development" }).emailMode).toBe("log");
    expect(testConfig({ NODE_ENV: "test" }).emailMode).toBe("auto");
    expect(testConfig({ NODE_ENV: "production" }).emailMode).toBe("auto");
    expect(testConfig({ EMAIL_MODE: "log" }).emailMode).toBe("log");
    expect(testConfig({ EMAIL_MODE: "smtp", SMTP_HOST: "smtp.resend.com" }).emailMode).toBe("smtp");
  });

  it("rejects invalid modes and smtp without a host (fail fast)", () => {
    expect(() => testConfig({ EMAIL_MODE: "pigeon" })).toThrow(/EMAIL_MODE/);
    expect(() => testConfig({ EMAIL_MODE: "smtp" })).toThrow(/SMTP_HOST/);
  });

  it("log mode never touches SMTP even when a host is configured", async () => {
    const app = await boot({ EMAIL_MODE: "log", SMTP_HOST: "127.0.0.1", SMTP_PORT: "9" });
    try {
      const alice = await loginAs(app, "alice");
      const bob = await loginAs(app, "bob");
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/events",
        headers: { cookie: alice.cookie },
        payload: { name: "Log mode", budgetAmount: 10 },
      });
      const eventId = created.json().id as string;
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: bob.id },
      });
      // Port 9 is closed: any real SMTP attempt would fail and record `failed`.
      const pub = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/publish`,
        headers: { cookie: alice.cookie },
      });
      expect(pub.statusCode).toBe(200);
      expect(pub.json().notifications).toMatchObject({ attempted: 2, sent: 2, failed: 0 });
    } finally {
      await app.close();
    }
  });
});

describe("publish email notifications", () => {
  it("dev-login captures OIDC-style email addresses", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice");
      expect(alice.email).toBe("alice@example.test");
      const bob = await loginAs(app, "bob", "Bob@Example.COM ");
      expect(bob.email).toBe("Bob@Example.COM");
      const bad = await app.inject({
        method: "POST",
        url: "/api/auth/dev-login",
        payload: { user: "mallory", email: "not-an-email" },
      });
      expect(bad.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it("helpers validate + build publish emails", () => {
    expect(isValidEmail("a@b.co")).toBe(true);
    expect(isValidEmail("nope")).toBe(false);
    expect(isValidEmail("a@b")).toBe(false);
    expect(isValidEmail(null)).toBe(false);
    const content = buildPublishEmail({
      eventId: "ev1",
      eventName: "Noël en famille",
      recipientDisplayName: "Alice",
      appOrigin: "http://localhost:32299",
    });
    expect(content.subject).toContain("Noël en famille");
    expect(content.text).toContain("http://localhost:32299/event.html?id=ev1");
    expect(content.text).toContain("Salut Alice !");
    expect(content.text).toContain("Joyeuses fêtes");
    expect(content.text).not.toMatch(/\bEUR\b|\bbudget\b/i);
    expect(content.html).toContain("event.html");
    expect(content.html).toContain("Découvrir mon destinataire");
    expect(content.html).toContain("ne pas y répondre");
    expect(content.html).not.toMatch(/\bEUR\b|\bbudget\b/i);
    // Design system (DESIGN.md — Deep Evergreen & Warm Paper), inlined.
    expect(content.html).toContain("#1D5C3A"); // primary evergreen header
    expect(content.html).toContain("#EC635E"); // secondary coral pill CTA
    expect(content.html).toContain("#D6F0DF"); // primary-container drawn pill
    expect(content.html).toContain("#FAF6E9"); // warm paper background
    expect(content.html).toContain("Gelasio"); // display stack
  });

  it("publish sends one email per participant and records the trail", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice");
      const bob = await loginAs(app, "bob");
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/events",
        headers: { cookie: alice.cookie },
        payload: { name: "Friends 2026", budgetAmount: 25 },
      });
      const eventId = created.json().id as string;
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: bob.id },
      });
      expect(app.mailOutbox).toHaveLength(0);
      const pub = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/publish`,
        headers: { cookie: alice.cookie },
      });
      expect(pub.statusCode).toBe(200);
      expect(pub.json().notifications).toMatchObject({
        attempted: 2,
        sent: 2,
        skipped: 0,
        failed: 0,
      });
      expect(app.mailOutbox).toHaveLength(2);
      const recipients = app.mailOutbox.map((m: { to: string }) => m.to).sort();
      expect(recipients).toEqual(["alice@example.test", "bob@example.test"]);
      expect(app.mailOutbox[0].subject).toContain("Friends 2026");
      expect(app.mailOutbox[0].text).toContain(`/event.html?id=${eventId}`);
      // Audit trail: organiser-only, contains recipient addresses.
      const trail = await app.inject({
        method: "GET",
        url: `/api/v1/events/${eventId}/notifications`,
        headers: { cookie: alice.cookie },
      });
      expect(trail.statusCode).toBe(200);
      expect(trail.json().notifications).toHaveLength(2);
      expect(trail.json().notifications[0]).toMatchObject({ type: "publish", status: "sent" });
      // Members and outsiders cannot read addresses.
      expect(
        (
          await app.inject({
            method: "GET",
            url: `/api/v1/events/${eventId}/notifications`,
            headers: { cookie: bob.cookie },
          })
        ).statusCode,
      ).toBe(403);
      const carol = await loginAs(app, "carol");
      expect(
        (
          await app.inject({
            method: "GET",
            url: `/api/v1/events/${eventId}/notifications`,
            headers: { cookie: carol.cookie },
          })
        ).statusCode,
      ).toBe(403);
    } finally {
      await app.close();
    }
  });

  it("participants without an email address are skipped, publish still succeeds", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice");
      const bob = await loginAs(app, "bob");
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/events",
        headers: { cookie: alice.cookie },
        payload: { name: "No mail bob", budgetAmount: 10 },
      });
      const eventId = created.json().id as string;
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: bob.id },
      });
      // Simulate an OIDC user whose provider withholds the email claim.
      app.sqlite.prepare(`UPDATE users SET email = NULL WHERE id = ?`).run(bob.id);
      const pub = await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/publish`,
        headers: { cookie: alice.cookie },
      });
      expect(pub.statusCode).toBe(200);
      expect(pub.json().notifications).toMatchObject({
        attempted: 2,
        sent: 1,
        skipped: 1,
        failed: 0,
      });
      expect(app.mailOutbox.map((m: { to: string }) => m.to)).toEqual(["alice@example.test"]);
      const trail = await app.inject({
        method: "GET",
        url: `/api/v1/events/${eventId}/notifications`,
        headers: { cookie: alice.cookie },
      });
      const byUser = Object.fromEntries(
        trail.json().notifications.map((n: any) => [n.userId, n.status]),
      );
      expect(byUser[alice.id]).toBe("sent");
      expect(byUser[bob.id]).toBe("skipped");
    } finally {
      await app.close();
    }
  });

  it("mailer failures are recorded as failed, publish still succeeds", async () => {
    const app = await boot();
    try {
      const alice = await loginAs(app, "alice");
      const created = await app.inject({
        method: "POST",
        url: "/api/v1/events",
        headers: { cookie: alice.cookie },
        payload: { name: "Flaky mail", budgetAmount: 10 },
      });
      const eventId = created.json().id as string;
      const bob = await loginAs(app, "bob");
      await app.inject({
        method: "POST",
        url: `/api/v1/events/${eventId}/participants`,
        headers: { cookie: alice.cookie },
        payload: { userId: bob.id },
      });
      const boom = {
        outbox: [] as never[],
        send: async () => {
          throw new Error("smtp down");
        },
      };
      const summary = await sendPublishNotifications(app.sqlite, boom as any, eventId, {
        appOrigin: "http://localhost:32299",
      });
      expect(summary).toMatchObject({ attempted: 2, sent: 0, skipped: 0, failed: 2 });
    } finally {
      await app.close();
    }
  });

  it("log transport records to the outbox without SMTP", async () => {
    const mailer = createMailer(
      {
        smtpHost: "",
        smtpPort: 587,
        smtpUser: "",
        smtpPass: "",
        smtpSecure: false,
        smtpFrom: "Santa <santa@example.com>",
      },
      { info: () => {}, warn: () => {}, error: () => {} },
    );
    await mailer.send({ to: "a@example.com", subject: "hi", text: "hello" });
    expect(mailer.outbox).toHaveLength(1);
  });

  it("smtp client delivers a message to a fake server", async () => {
    const received: string[] = [];
    const server = net.createServer((socket) => {
      socket.write("220 fake ESMTP\r\n");
      let stage = 0;
      let buf = "";
      socket.on("data", (chunk) => {
        buf += chunk.toString("utf8");
        const run = () => {
          if (stage === 0 && buf.includes("EHLO")) {
            buf = "";
            stage = 1;
            socket.write("250-fake\r\n250 AUTH LOGIN\r\n");
            return run();
          }
          if (stage === 1 && buf.includes("AUTH LOGIN")) {
            buf = "";
            stage = 2;
            socket.write("334 VXNlcm5hbWU6\r\n");
            return run();
          }
          if (stage === 2 && buf.includes("\r\n")) {
            buf = "";
            stage = 3;
            socket.write("334 UGFzc3dvcmQ6\r\n");
            return run();
          }
          if (stage === 3 && buf.includes("\r\n")) {
            buf = "";
            stage = 4;
            socket.write("235 ok\r\n");
            return run();
          }
          if (stage === 4 && buf.startsWith("MAIL FROM")) {
            buf = "";
            stage = 5;
            socket.write("250 ok\r\n");
            return run();
          }
          if (stage === 5 && buf.startsWith("RCPT TO")) {
            buf = "";
            stage = 6;
            socket.write("250 ok\r\n");
            return run();
          }
          if (stage === 6 && buf.startsWith("DATA")) {
            buf = "";
            stage = 7;
            socket.write("354 end with .\r\n");
            return run();
          }
          if (stage === 7 && buf.includes("\r\n.\r\n")) {
            received.push(buf);
            buf = "";
            stage = 8;
            socket.write("250 queued\r\n");
            return run();
          }
          if (stage === 8 && buf.startsWith("QUIT")) {
            socket.write("221 bye\r\n");
            socket.end();
          }
        };
        run();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as net.AddressInfo).port;
    try {
      await sendViaSmtp(
        {
          host: "127.0.0.1",
          port,
          user: "u",
          pass: "p",
          secure: false,
          from: "Santa <santa@example.com>",
          timeoutMs: 5000,
        },
        { to: "bob@example.com", subject: "draw!", text: "hello" },
      );
      expect(received).toHaveLength(1);
      expect(received[0]).toContain("bob@example.com");
    } finally {
      server.close();
    }
  });
});
