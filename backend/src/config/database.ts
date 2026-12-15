import mongoose from 'mongoose';

const globalForMongoose = globalThis as typeof globalThis & {
  __mockmateMongoConnectPromise?: Promise<typeof mongoose> | null;
  __mockmateMongoListenersAttached?: boolean;
};

function attachConnectionListeners(): void {
  if (globalForMongoose.__mockmateMongoListenersAttached) {
    return;
  }
  globalForMongoose.__mockmateMongoListenersAttached = true;

  mongoose.connection.on('disconnected', () => {
    globalForMongoose.__mockmateMongoConnectPromise = null;
  });
  mongoose.connection.on('error', () => {
    globalForMongoose.__mockmateMongoConnectPromise = null;
  });
}

export async function connectDatabase(mongoUri: string): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  attachConnectionListeners();
  return mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 12_000,
    connectTimeoutMS: 12_000,
    socketTimeoutMS: 45_000,
    maxPoolSize: 5,
    minPoolSize: 0,
    maxIdleTimeMS: 30_000,
  });
}

async function connectWithRetry(mongoUri: string): Promise<typeof mongoose> {
  try {
    return await connectDatabase(mongoUri);
  } catch (firstErr) {
    // After a serverless container freeze/thaw, stale sockets can fail once; reset topology and retry.
    await mongoose.disconnect().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 250));
    try {
      return await connectDatabase(mongoUri);
    } catch {
      throw firstErr;
    }
  }
}

export async function ensureDatabaseConnected(mongoUri: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (globalForMongoose.__mockmateMongoConnectPromise) {
    return globalForMongoose.__mockmateMongoConnectPromise;
  }

  if (mongoose.connection.readyState === 2) {
    try {
      await mongoose.connection.asPromise();
      if (getDatabaseConnectionState() === 'connected') {
        return mongoose;
      }
    } catch {
      await mongoose.disconnect().catch(() => undefined);
    }
  } else if (mongoose.connection.readyState === 3) {
    await mongoose.disconnect().catch(() => undefined);
  }

  const pending = connectWithRetry(mongoUri).finally(() => {
    globalForMongoose.__mockmateMongoConnectPromise = null;
  });

  globalForMongoose.__mockmateMongoConnectPromise = pending;
  return pending;
}

export function getDatabaseConnectionState(): 'disconnected' | 'connected' | 'connecting' | 'disconnecting' {
  switch (mongoose.connection.readyState) {
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    case 3:
      return 'disconnecting';
    default:
      return 'disconnected';
  }
}
