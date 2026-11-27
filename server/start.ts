import { startGameServer } from './index.ts';

// Dedicated production entry point: `server/index.ts` only self-starts when it
// is executed directly, so the bundled build needs its own bootstrap.
startGameServer().catch((err) => {
  console.error('[NCAUU Online] Failed to start server:', err);
  process.exit(1);
});
