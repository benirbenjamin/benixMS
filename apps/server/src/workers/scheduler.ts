import { prisma } from '../db.js';
import { logger } from '../logger.js';
import { processEmailQueue } from '../email/service.js';
import { runScheduledJobs } from './jobs.js';

const INTERVAL_MS = 30_000;
const JOBS_EVERY_MS = 10 * 60_000;

let timer: NodeJS.Timeout | null = null;
let running = false;
let lastJobsAt = 0;

export async function runBackgroundTick() {
  if (running) return;
  running = true;
  try {
    await processEmailQueue(25);
    await expireStaleDrafts();
    if (Date.now() - lastJobsAt >= JOBS_EVERY_MS) {
      lastJobsAt = Date.now();
      await runScheduledJobs(new Date());
    }
  } catch (err) {
    logger.warn({ err }, 'Background tick failed');
  } finally {
    running = false;
  }
}

async function expireStaleDrafts() {
  await prisma.aiDraft.updateMany({
    where: { status: 'PENDING', expiresAt: { lt: new Date() } },
    data: { status: 'EXPIRED' },
  });
}

/** Start the lightweight in-process worker (email queue, draft expiry, scheduled jobs). */
export function startScheduler() {
  if (timer) return;
  timer = setInterval(() => {
    void runBackgroundTick();
  }, INTERVAL_MS);
  // Run once on boot.
  void runBackgroundTick();
  logger.info('Background scheduler started');
}

export function stopScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
