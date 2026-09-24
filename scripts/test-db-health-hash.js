import { query, pool } from '../src/config/db.js';
import { computeMessagesSignature, isMessagePrefixMatch, isMessagePrefix } from '../src/services/spendGuard.js';

async function main() {
  const res = await query(`
    SELECT id, session_id, developer_key_id, created_at, cost_usd, prompt_text
    FROM public.prompt_logs
    WHERE org_id = '710ee5ef-745b-41b4-a177-80dcae7386e9'
    ORDER BY created_at ASC;
  `);

  console.log('Total org logs:', res.rows.length);

  // Group by db-health-check
  const dbHealthLogs = res.rows.filter(r => {
    const text = typeof r.prompt_text === 'string' ? r.prompt_text : '';
    return text.includes('db-health-check');
  });

  console.log('Found dbHealthLogs:', dbHealthLogs.length);

  let directMatches = 0;
  let hashMatches = 0;
  let prevParsed = null;
  let prevSig = null;
  let mismatches = [];

  for (let i = 0; i < dbHealthLogs.length; i++) {
    const log = dbHealthLogs[i];
    let parsed = null;
    try { parsed = JSON.parse(log.prompt_text); } catch (e) {}

    if (i > 0 && prevParsed && parsed) {
      const isDirect = isMessagePrefix(prevParsed, parsed);
      const isHash = isMessagePrefixMatch(prevSig?.hash, prevSig?.count, parsed);
      if (isDirect) directMatches++;
      if (isHash) hashMatches++;
      if (isDirect !== isHash) {
        mismatches.push({
          turn: i,
          direct: isDirect,
          hash: isHash,
          prevCount: prevParsed.length,
          currCount: parsed.length
        });
      }
    }
    prevParsed = parsed;
    if (parsed) {
      prevSig = computeMessagesSignature(parsed);
    }
  }

  console.log(`Direct prefix matches: ${directMatches} / ${dbHealthLogs.length - 1}`);
  console.log(`Hash prefix matches:   ${hashMatches} / ${dbHealthLogs.length - 1}`);
  if (mismatches.length > 0) {
    console.log('Mismatches:', JSON.stringify(mismatches, null, 2));
  } else {
    console.log('✅ 100% IDENTICAL prefix matching between direct array and hash approach across all turns!');
  }

  await pool.end();
}

main().catch(console.error);
