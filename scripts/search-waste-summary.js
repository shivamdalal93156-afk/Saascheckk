import fs from 'fs';
import path from 'path';

function searchDir(dir, pattern, results = []) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist' || entry.name === '.agents') {
      continue;
    }
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      searchDir(fullPath, pattern, results);
    } else if (/\.(js|jsx|ts|tsx|json|html|md|sql)$/.test(entry.name)) {
      const content = fs.readFileSync(fullPath, 'utf8');
      if (content.includes(pattern)) {
        results.push(fullPath);
      }
    }
  }
  return results;
}

console.log('--- Search: /api/organization/waste-summary ---');
const r1 = searchDir('.', '/api/organization/waste-summary');
r1.forEach(f => console.log('Found in:', f));

console.log('\n--- Search: waste-summary ---');
const r2 = searchDir('.', 'waste-summary');
r2.forEach(f => console.log('Found in:', f));
