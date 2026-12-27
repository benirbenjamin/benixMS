import { createApp } from './app.js';
import { config } from './config.js';
import { prisma } from './db.js';
import { logger } from './logger.js';
import { startScheduler } from './workers/scheduler.js';

async function main() {
  await prisma.$connect().catch((err) => {
    logger.error({ err }, 'Database connection failed — check DATABASE_URL');
  });
  const app = createApp();
  app.listen(config.port, () => {
    logger.info(`BenixMS API listening on http://localhost:${config.port}`);
  });
  if (!config.isProd || process.env.ENABLE_WORKERS === 'true') {
    startScheduler();
  }
}

main().catch((err) => {
  logger.error(err, 'Fatal startup error');
  process.exit(1);
});
