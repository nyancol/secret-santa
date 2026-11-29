import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config.js";
import { getSqlite, requireUserId } from "../db/access.js";
import { packageVersion } from "../observability/env.js";
import {
  buildBugBody,
  buildFeatureBody,
  buildReporter,
  createGithubIssue,
  type FetchFn,
} from "./github-app.js";

const TITLE_MAX = 140;
const FIELD_MAX = 1000;

function clean(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  if (t === "" || t.length > max) return null;
  return t;
}

export interface FeedbackRouteDeps {
  config: AppConfig;
  fetchFn?: FetchFn;
}

export function registerFeedbackRoutes(app: FastifyInstance, deps: FeedbackRouteDeps): void {
  app.post(
    "/api/v1/feedback",
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "1 minute",
          keyGenerator: (req: { userId?: string; ip?: string }) => req.userId ?? req.ip ?? "anon",
        },
      },
    },
    async (req, reply) => {
      const userId = requireUserId(req);
      const config = deps.config;
      if (!config.feedbackEnabled) {
        return reply.code(503).send({ error: "feedback_not_configured" });
      }
      const b = (req.body ?? {}) as Record<string, unknown>;
      const type = b.type === "bug" || b.type === "idea" ? b.type : null;
      const title = clean(b.title, TITLE_MAX);
      if (!type || !title) return reply.code(422).send({ error: "validation_error" });

      let body = "";
      let ghTitle = "";
      let labels: string[] = [];
      if (type === "bug") {
        const observed = clean(b.observed, FIELD_MAX);
        const expected = clean(b.expected, FIELD_MAX);
        const repro = clean(b.repro, FIELD_MAX);
        if (!observed || !expected || !repro) {
          return reply.code(422).send({ error: "validation_error" });
        }
        ghTitle = `[bug] ${title}`;
        labels = ["bug", "needs-discussion"];
        const sqlite = getSqlite(app);
        const row = sqlite
          .prepare(`SELECT display_name AS displayName FROM users WHERE id = ?`)
          .get(userId) as { displayName: string | null } | undefined;
        body = buildBugBody({
          observed,
          expected,
          repro,
          reporter: buildReporter({
            displayName: row?.displayName ?? null,
            userId,
            version: packageVersion(),
          }),
        });
      } else {
        const problem = clean(b.problem, FIELD_MAX);
        const done = clean(b.done, FIELD_MAX);
        if (!problem || !done) return reply.code(422).send({ error: "validation_error" });
        ghTitle = `[feat] ${title}`;
        labels = ["enhancement", "needs-discussion"];
        const sqlite = getSqlite(app);
        const row = sqlite
          .prepare(`SELECT display_name AS displayName FROM users WHERE id = ?`)
          .get(userId) as { displayName: string | null } | undefined;
        body = buildFeatureBody({
          problem,
          done,
          reporter: buildReporter({
            displayName: row?.displayName ?? null,
            userId,
            version: packageVersion(),
          }),
        });
      }

      try {
        const issue = await createGithubIssue(
          {
            appId: config.feedbackGithubAppId,
            privateKeyPem: config.feedbackGithubPrivateKey,
            installationId: config.feedbackGithubInstallationId,
            repo: config.feedbackGithubRepo,
          },
          { title: ghTitle, body, labels },
          deps.fetchFn,
          7000,
        );
        app.log.info({ issueNumber: issue.number, type }, "feedback.issue_created");
        return reply.code(201).send({ number: issue.number, url: issue.url });
      } catch (err) {
        app.log.error({ err }, "feedback github create failed");
        return reply.code(500).send({ error: "internal_error" });
      }
    },
  );
}
