import { loadEnv } from '@solucien/config';
import { migrate, openDatabase } from '@solucien/database';

const env = loadEnv();
const db = openDatabase(env.DATABASE_PATH);
const applied = migrate(db);
console.info(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'Database is up to date.');
db.close();
