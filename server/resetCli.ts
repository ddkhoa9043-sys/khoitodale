import { getDb } from './db.ts';
import { seedDemoData } from './seed.ts';

const db = getDb();
seedDemoData(db);
console.log('SMARKING SQLite database reset & seeded with 17 ERD tables successfully.');
