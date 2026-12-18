import { createServer } from 'node:http';
import { getEnv } from './config/env.js';
import { buildAppConfig } from './config/appConfig.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { createApp } from './app.js';
import { createRealtimeServer } from './realtime/socketServer.js';
import { createEngineDeps } from './services/engine/context.js';
import { runMaintenance, startScheduler } from './services/sessionService.js';
import { startKeepAwake } from './utils/keepAwake.js';
import { getSettings } from './services/settingsService.js';

async function main(): Promise<void> {
  const env = getEnv();
  await connectDatabase(env.MONGODB_URI, env.MONGODB_DB_NAME);
  await getSettings(); // ensure the settings singleton exists
  console.log(`[db] connected to database "${env.MONGODB_DB_NAME}"`);

  const config = buildAppConfig(env);
  const deps = createEngineDeps({
    qrSecret: config.qrSecret,
    tableId: config.tableId,
    scanBaseUrl: `${config.clientOrigins[0] ?? 'http://localhost:5173'}/scan`,
  });

  // Restart recovery: all state is in MongoDB. Run housekeeping once now (expired check-ins,
  // missed daily reset), then keep it running.
  await runMaintenance(deps).catch((err) => console.error('[recovery]', err));
  const stopScheduler = startScheduler(deps);
  const stopKeepAwake = startKeepAwake();

  const app = createApp(config, deps);
  const httpServer = createServer(app);
  const realtime = createRealtimeServer(httpServer, config, deps.events);
  httpServer.on('error', (err) => {
    console.error('[http] server error:', err.message);
    process.exit(1);
  });
  httpServer.listen(env.PORT, () => {
    console.log(`[http] TT Arena ${config.clientDir ? 'app' : 'API'} listening on port ${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[app] ${signal} received, shutting down`);
    stopScheduler();
    stopKeepAwake();
    await realtime.close(); // also closes the HTTP server

    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[app] failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
