import type { FastifyInstance } from "fastify";
import { registerUserDirectoryRoutes } from "./users.routes.js";
import { registerEventCrudRoutes } from "./event-crud.routes.js";
import { registerParticipantRoutes } from "./participants.routes.js";
import { registerExclusionRoutes } from "./exclusions.routes.js";
import { registerDrawRoutes } from "./draw.routes.js";

export function registerEventRoutes(app: FastifyInstance): void {
  registerUserDirectoryRoutes(app);
  registerEventCrudRoutes(app);
  registerParticipantRoutes(app);
  registerExclusionRoutes(app);
  registerDrawRoutes(app);
}

export { doPublish } from "./draw.routes.js";
export { listExclusions } from "./exclusions.routes.js";
