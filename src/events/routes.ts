import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config.js";
import { registerUserDirectoryRoutes } from "./users.routes.js";
import { registerEventCrudRoutes } from "./event-crud.routes.js";
import { registerParticipantRoutes } from "./participants.routes.js";
import { registerExclusionRoutes } from "./exclusions.routes.js";
import { registerDrawRoutes } from "./draw.routes.js";
import { registerNotificationRoutes } from "./notifications.routes.js";

export function registerEventRoutes(app: FastifyInstance, deps?: { config: AppConfig }): void {
  registerUserDirectoryRoutes(app);
  registerEventCrudRoutes(app);
  registerParticipantRoutes(app);
  registerExclusionRoutes(app);
  registerDrawRoutes(app, deps);
  registerNotificationRoutes(app);
}

export { doPublish } from "./draw.routes.js";
export { listExclusions } from "./exclusions.routes.js";
