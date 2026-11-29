import type { FastifyInstance } from "fastify";
import { registerShippingProfileRoutes } from "./profile.routes.js";
import { registerWishlistRoutes } from "./wishlist.routes.js";
import { registerDirectoryRoutes } from "./directory.routes.js";

export function registerProfileRoutes(app: FastifyInstance): void {
  registerShippingProfileRoutes(app);
  registerWishlistRoutes(app);
  registerDirectoryRoutes(app);
}
