import type { FastifyInstance } from "fastify";
import { getSqlite } from "../db/access.js";

export function registerUserDirectoryRoutes(app: FastifyInstance): void {
  // ── User directory for invite picker ──
  app.get(
    "/api/v1/users",
    {
      schema: {
        querystring: {
          type: "object",
          properties: { search: { type: "string", maxLength: 100 } },
        },
      },
    },
    async (req, _reply) => {
      const sqlite = getSqlite(app);
      const q = ((req.query as { search?: string } | undefined)?.search ?? "").trim();
      let rows: { id: string; display_name: string | null; avatar_url: string | null }[];
      if (!q) {
        rows = sqlite
          .prepare(
            `SELECT id, display_name, avatar_url FROM users ORDER BY created_at DESC LIMIT 50`,
          )
          .all() as unknown as {
          id: string;
          display_name: string | null;
          avatar_url: string | null;
        }[];
      } else {
        rows = sqlite
          .prepare(
            `SELECT id, display_name, avatar_url FROM users WHERE display_name LIKE ? ESCAPE '\\' ORDER BY display_name LIMIT 50`,
          )
          .all(`%${q.replace(/[\\%_]/g, (c: string) => `\\${c}`)}%`) as unknown as {
          id: string;
          display_name: string | null;
          avatar_url: string | null;
        }[];
      }
      return rows.map((r) => ({
        id: r.id,
        displayName: r.display_name ?? null,
        avatarUrl: r.avatar_url ?? null,
      }));
    },
  );
}
