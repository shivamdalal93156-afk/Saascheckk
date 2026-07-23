import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is missing.');
}

export const pool = new Pool({
  connectionString,
  ssl: {
    rejectUnauthorized: false // Required for Supabase / AWS RDS hosted instances
  }
});

// Handle idle pooler connection resets gracefully without crashing process
pool.on('error', (err) => {
  console.error('[DB Pool Idle Connection Error]:', err.message);
});

export const query = (text, params) => pool.query(text, params);
