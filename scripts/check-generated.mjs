//  Fails when src/generated differs from what `pnpm generate` produces from openapi/openapi.json (run after it).
import {execSync} from 'node:child_process';

const changes = execSync('git status --porcelain -- src/generated', {encoding: 'utf8'});
if (changes.trim() !== '') {
    console.error(`src/generated is out of date with openapi/openapi.json. Run pnpm generate and commit:\n${changes}`);
    process.exit(1);
}
console.log('src/generated matches openapi/openapi.json');
