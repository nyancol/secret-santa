// MUST stay first: starts the OTEL SDK before fastify/pino are loaded so
// auto-instrumentation patches apply. See observability/register.ts.
import { observability } from "./observability/register.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error("Invalid config: %s", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
  if (observability.enabled) {
    console.info(
      "OTEL exporting to %s service=%s env=%s version=%s",
      config.otelEndpoint,
      config.otelServiceName,
      config.otelEnvironment,
      config.otelServiceVersion,
    );
  }
  const { app } = await buildApp({ config });
  try {
    await app.listen({ port: config.port, host: config.host });
  } catch (err) {
    app.log.error(err);
    try {
      await observability.shutdown();
    } catch (shutdownErr) {
      app.log.warn({ err: shutdownErr }, "otel shutdown during listen failure failed (ignoring)");
    }
    process.exit(1);
  }

  // Graceful shutdown: SIGTERM (docker stop / Arcane redeploy) and SIGINT
  // stop accepting new connections, drain in-flight requests via app.close()
  // then flush OTEL. Watchdog forces exit inside Docker's default 10s stop
  // grace period.
  let shuttingDown = false;
  const shutdownTimeoutMs = config.shutdownTimeoutMs;
  async function gracefulShutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      app.log.info({ signal }, "shutting down: draining connections");
    } catch (err) {
      console.warn("log during shutdown failed (%s)", signal, err);
    }
    try {
      (app.server as unknown as { closeIdleConnections?: () => void })?.closeIdleConnections?.();
    } catch (err) {
      app.log.debug({ err }, "closeIdleConnections failed (ignoring)");
    }
    const force = setTimeout(() => {
      try {
        app.log.warn({ signal }, "graceful shutdown timed out, forcing exit");
      } catch (err) {
        console.warn("log during forced shutdown failed (%s)", signal, err);
      }
      process.exit(1);
    }, shutdownTimeoutMs);
    force?.unref?.();
    try {
      await app.close();
    } catch (err) {
      try {
        app.log.error({ err }, "error during app.close");
      } catch (logErr) {
        console.warn("app.close failed and logging failed", logErr);
      }
    }
    try {
      await observability.shutdown();
    } catch (err) {
      console.warn("otel shutdown during graceful shutdown failed (ignoring)", err);
    }
    clearTimeout(force);
    process.exit(0);
  }
  process.once("SIGTERM", () => void gracefulShutdown("SIGTERM"));
  process.once("SIGINT", () => void gracefulShutdown("SIGINT"));
}

void main();
