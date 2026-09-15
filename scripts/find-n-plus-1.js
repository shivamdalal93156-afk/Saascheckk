import fs from 'fs';
import path from 'path';

function findFiles(dir, exts = ['.js']) {
  let files = [];
  for (const item of fs.readdirSync(dir)) {
    const full = path.join(dir, item);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (item !== 'node_modules' && item !== '.git') {
        files = files.concat(findFiles(full, exts));
      }
    } else if (exts.includes(path.extname(full))) {
      files.push(full);
    }
  }
  return files;
}

const jsFiles = findFiles('./src');
console.log(`Analyzing ${jsFiles.length} JS files in ./src for N+1 query patterns...\n`);

const results = [];

for (const file of jsFiles) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n');

  // Simple scan for loop patterns followed by query within block
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/(for\s*\(|while\s*\(|\.forEach\(|\.map\(async)/.test(line) && !line.trim().startsWith('//')) {
      // Look forward up to 30 lines for await query(
      let depth = 0;
      for (let j = i; j < Math.min(lines.length, i + 35); j++) {
        const subLine = lines[j];
        if (subLine.includes('{')) depth++;
        if (subLine.includes('}')) depth--;
        if (/await\s+(query|pool\.query)\(/.test(subLine) && !subLine.trim().startsWith('//')) {
          results.push({
            file,
            loopLine: i + 1,
            loopText: line.trim(),
            queryLine: j + 1,
            queryText: subLine.trim()
          });
          break;
        }
      }
    }
  }
}

console.log(`Found ${results.length} instances of queries inside loops:`);
results.forEach((r, idx) => {
  console.log(`${idx + 1}. [${r.file}:${r.queryLine}] inside loop at line ${r.loopLine}`);
  console.log(`   Loop : ${r.loopText}`);
  console.log(`   Query: ${r.queryText}\n`);
});
