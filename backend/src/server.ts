import { createApp } from './app.js';
import { connectDatabase } from './config/database.js';
import { assertStartupReadiness, getEnv } from './config/env.js';

async function bootstrap(): Promise<void> {
  const env = getEnv();
  const readiness = assertStartupReadiness(env);

  if (env.MONGODB_URI) {
    await connectDatabase(env.MONGODB_URI);
    console.log('Connected to MongoDB.');
  } else {
    console.warn(
      '[Warning] MONGODB_URI is not configured. Running in degraded dev mode (assessment features disabled).'
    );
  }

  if (!readiness.allAssessmentServicesReady) {
    console.warn('[Warning] Some external services are not configured yet:', readiness);
  }

  const app = createApp();
  app.listen(env.PORT, () => {
    console.log(`MockMate backend listening on port ${env.PORT} (${env.NODE_ENV})`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start MockMate backend:', err instanceof Error ? err.message : err);
  process.exit(1);
});
