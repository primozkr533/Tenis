import { loadConfig } from './config';
import { createServer } from './server';

const cfg = loadConfig();
createServer(cfg)
  .then((s) => {
    s.app.log.info(`Swing Tennis server listening on ${s.url}`);
    const shutdown = () => {
      s.close().finally(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
