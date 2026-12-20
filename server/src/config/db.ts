import mongoose from 'mongoose';
import * as models from '../models/index.js';

/** Connects to MongoDB and makes sure all indexes (incl. partial unique ones) exist. */
export async function connectDatabase(uri: string, dbName: string): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 15_000 });

  const allModels = [
    models.UserModel,
    models.QueueEntryModel,
    models.TeamModel,
    models.MatchModel,
    models.GameSessionModel,
    models.ActivityLogModel,
    models.SettingsModel,
    models.CounterModel,
  ];
  // Collections must exist before they are used inside transactions.
  for (const m of allModels) await m.createCollection();
  await migrateEmployeeIdIndex();
  // createIndexes (not syncIndexes) so we never drop indexes someone added manually.
  await Promise.all(allModels.map((m) => m.createIndexes()));
  return mongoose;
}

/**
 * Employee ID became optional: the old index (unique for every document, so only one account
 * could be without an ID) is replaced by a partial one ("unique when set"). Safe to run on
 * every start: it only drops the legacy index if it is still there.
 */
export async function migrateEmployeeIdIndex(): Promise<void> {
  const indexes = await models.UserModel.collection.indexes();
  // Same story for email, which became optional when phone sign-up was added.
  for (const name of ['employeeId_1', 'email_1']) {
    if (indexes.some((i) => i.name === name && !i.partialFilterExpression)) {
      await models.UserModel.collection.dropIndex(name);
      console.log(`[db] replaced the ${name} index (field is now optional)`);
    }
  }
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
