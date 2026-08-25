import { startApp } from './app.js';
import { loadConfig } from './config/env.js';
import { logger } from './utils/logger.js';

try {
  const config = loadConfig();
  const application = await startApp(config);
  process.once('SIGINT', () => void application.stop('SIGINT'));
  process.once('SIGTERM', () => void application.stop('SIGTERM'));
} catch (error) {
  logger.error('application failed to start', { error });
  process.exitCode = 1;
}

