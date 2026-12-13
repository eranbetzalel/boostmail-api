//  Fails unless the npm package would contain exactly the built client, the README, the licence and package.json.
import {execSync} from 'node:child_process';

const [pack] = JSON.parse(execSync('npm pack --dry-run --json --ignore-scripts', {encoding: 'utf8'}));
const files = pack.files.map((file) => file.path).sort();
const unexpected = files.filter((path) => !/^(dist\/.+\.(js|d\.ts)|README\.md|LICENSE|package\.json)$/.test(path));
for (const required of ['dist/index.js', 'dist/index.d.ts', 'README.md', 'LICENSE', 'package.json']) {
    if (!files.includes(required)) {
        unexpected.push(`missing: ${required}`);
    }
}
if (unexpected.length > 0) {
    console.error(`Unexpected package contents:\n${unexpected.join('\n')}`);
    process.exit(1);
}
console.log(`${pack.name}@${pack.version}: ${files.length} files, ${pack.size} bytes packed`);
