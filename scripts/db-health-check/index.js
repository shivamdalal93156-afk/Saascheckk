#!/usr/bin/env node
import { pool } from '../../src/config/db.js';
import { describeTarget } from './lib/env.js';
import { banner, renderTable, red, green, yellow, bold } from './lib/output.js';
import rlsCommand from './commands/rls.js';
import orgsCommand from './commands/orgs.js';
import orphansCommand from './commands/orphans.js';
import spendCommand from './commands/spend.js';

const COMMANDS = {
  rls: rlsCommand,
  orgs: orgsCommand,
  orphans: orphansCommand,
  spend: spendCommand,
};

const HELP = `
db-health-check — SaaSCheck database health report

Usage:
  db-health-check <command> [args]

Commands:
  rls              Row-Level Security audit of all public tables
  orgs             Real vs. test data detector for the organizations table
  orphans          Find developer_keys / proxy_routes rows with broken org references
  spend <org_id>   Spend summary (prompt_logs + manual_spend) for one organization

Options:
  -h, --help       Show this help message

Exit codes:
  0  healthy / no findings
  1  findings reported (e.g. customer-data table with RLS disabled)
  2  usage error or unexpected failure

Environment:
  Connects via src/config/db.js, so NODE_ENV=test + USE_PROD_DB!=true
  targets the test database (.env.test); anything else targets DATABASE_URL.
`;

async function main() {
  const [cmd, ...args] = process.argv.slice(2);

  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    console.log(HELP);
    return 0;
  }

  const handler = COMMANDS[cmd];
  if (!handler) {
    console.error(red(`Unknown subcommand: ${cmd}`));
    console.log(HELP);
    return 2;
  }

  banner(`db-health-check ${cmd}`, describeTarget());
  return await handler(args);
}

main()
  .then((code) => {
    process.exitCode = code ?? 0;
  })
  .catch((err) => {
    console.error(red(`\nError: ${err.message}`));
    process.exitCode = 2;
  })
  .finally(() => {
    pool.end().catch(() => {});
  });
