// Describes which database the CLI will connect to, mirroring the
// selection logic in src/config/db.js. Never prints credentials.
export function describeTarget() {
  const isTest = process.env.NODE_ENV === 'test' && Boolean(process.env.DATABASE_URL_TEST) && process.env.USE_PROD_DB !== 'true';
  const connectionString = isTest
    ? process.env.DATABASE_URL_TEST
    : process.env.DATABASE_URL;

  let host = null;
  let database = null;
  if (connectionString) {
    try {
      const url = new URL(connectionString);
      host = url.hostname;
      database = url.pathname.replace(/^\//, '');
    } catch {
      // Unparseable URL — report nothing rather than risk leaking credentials.
    }
  }

  return {
    mode: isTest ? 'test (NODE_ENV=test, .env.test)' : 'default (DATABASE_URL)',
    host: host || '(unknown)',
    database: database || '(unknown)',
  };
}
