import { db, DB_TABLES, initializeDatabase } from '../db';

export async function clearTestData() {
  const tables = DB_TABLES;
  await db.transaction('rw', tables.map((name) => db.table(name)), async () => {
    for (const name of tables) await db.table(name).clear();
  });
  await initializeDatabase();
}
