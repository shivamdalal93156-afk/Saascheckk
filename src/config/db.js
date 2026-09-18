import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';

// Load default configuration (.env)
dotenv.config();

// In test mode, only override if .env.test and DATABASE_URL_TEST are explicitly configured
if (process.env.NODE_ENV === 'test' && process.env.DATABASE_URL_TEST && process.env.USE_PROD_DB !== 'true') {
  dotenv.config({ path: path.resolve(process.cwd(), '.env.test'), override: true });
}

const { Pool } = pg;

// Cleanly default to production Supabase DATABASE_URL
const connectionString = (process.env.NODE_ENV === 'test' && process.env.DATABASE_URL_TEST && process.env.USE_PROD_DB !== 'true')
  ? process.env.DATABASE_URL_TEST
  : process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is missing.');
}

const isLocalHost = connectionString.includes('127.0.0.1') || connectionString.includes('localhost') || connectionString.includes(':5433') || connectionString.includes('172.');

// Serverless-safe pool configuration
const maxConnections = parseInt(process.env.DB_POOL_MAX || '20', 10);
const idleTimeout = parseInt(process.env.DB_IDLE_TIMEOUT_MS || '5000', 10);

export const pool = new Pool({
  connectionString,
  max: maxConnections,
  idleTimeoutMillis: idleTimeout,
  connectionTimeoutMillis: 15000,
  ssl: isLocalHost ? false : { rejectUnauthorized: false }
});

// Handle idle pooler connection resets gracefully without crashing process
pool.on('error', (err) => {
  console.error('[DB Pool Idle Connection Error]:', err.message);
});

export const query = async (text, params) => {
  let lastErr = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await pool.query(text, params);
    } catch (err) {
      lastErr = err;
      const isTransient = /connection terminated|timeout|ECONNRESET/i.test(err.message || '');
      if (isTransient && attempt < 3) {
        await new Promise(r => setTimeout(r, attempt * 500));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
};
