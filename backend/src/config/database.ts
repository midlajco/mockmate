import mongoose from 'mongoose';

const globalForMongoose = globalThis as typeof globalThis & {
  __mockmateMongoConnectPromise?: Promise<typeof mongoose> | null;
};

export async function connectDatabase(mongoUri: string): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  return mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 10,
  });
}

export async function ensureDatabaseConnected(mongoUri: string): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (!globalForMongoose.__mockmateMongoConnectPromise) {
    globalForMongoose.__mockmateMongoConnectPromise = connectDatabase(mongoUri).catch((err) => {
      globalForMongoose.__mockmateMongoConnectPromise = null;
      throw err;
    });
  }

  return globalForMongoose.__mockmateMongoConnectPromise;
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
