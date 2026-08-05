import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL environment variable is missing.');
}

// Serverless-safe pool configuration (Supabase session pool size limit is 15 connections total)
const maxConnections = parseInt(process.env.DB_POOL_MAX || '3', 10);
const idleTimeout = parseInt(process.env.DB_IDLE_TIMEOUT_MS || '2000', 10);

export const pool = new Pool({
  connectionString,
  max: maxConnections, // Default 3 connections max per Node instance (fits within Supabase 15 connection cap)
  idleTimeoutMillis: idleTimeout, // Close idle connections quickly (2s)
  connectionTimeoutMillis: 5000, // Fast fail (5s) if connection pool exhausted
  ssl: {
    rejectUnauthorized: false // Required for Supabase / AWS RDS hosted instances
  }
});

// Handle idle pooler connection resets gracefully without crashing process
pool.on('error', (err) => {
  console.error('[DB Pool Idle Connection Error]:', err.message);
});

export const query = async (text, params) => {
  try {
    return await pool.query(text, params);
  } catch (err) {
    if (err.message && (err.message.includes('Connection terminated') || err.message.includes('closed') || err.message.includes('timeout'))) {
      console.warn('[DB Query Retry] Connection reset encountered, retrying query once:', err.message);
      return await pool.query(text, params);
    }
    throw err;
  }
};
