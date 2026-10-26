import { config } from 'dotenv';
config({ path: '../../.env' });
config();
import { createApiApp } from './app.js';

const app = await createApiApp();

const port = Number(process.env.API_PORT ?? 4000);
const host = process.env.API_HOST ?? '0.0.0.0';
try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(
    { errorType: error instanceof Error ? error.name : 'Error' },
    'API server failed to listen',
  );
  process.exit(1);
}
