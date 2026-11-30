#!/usr/bin/env node

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { nextVersion } = require('./version');

function run(command) {
  execSync(command, { stdio: 'inherit' });
}

function main() {
  const push = process.argv.includes('--push');
  const packagePath = path.join(__dirname, '..', 'package.json');
  const packageJson = JSON.parse(fs.readFileSync(packagePath, 'utf8'));
  const current = packageJson.version;

  let next;
  try {
    next = nextVersion(current);
  } catch (error) {
    console.error(`无法计算下一个版本：${error.message}`);
    process.exit(1);
  }

  console.log(`当前版本 ${current} → ${next}`);

  packageJson.version = next;
  fs.writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);

  run('git add package.json package-lock.json');
  run(`git commit -m "Bump version to ${next}"`);
  run(`git tag -a v${next} -m "Release v${next}"`);

  if (push) {
    run('git push origin main');
    run(`git push origin v${next}`);
    console.log(`\n已推送，流水线会构建并发布 v${next}。`);
    return;
  }

  console.log(`\n本地已提交并打标签，推送后流水线会发布 v${next}：`);
  console.log('  git push origin main');
  console.log(`  git push origin v${next}`);
  console.log('\n或者直接用 npm run release:push 一步完成。');
}

// `node --test tools/` executes every file it finds as its own entry point. That
// once ran a release by accident, so a release now needs a real terminal.
if (require.main === module && !process.env.NODE_TEST_CONTEXT) {
  main();
}
