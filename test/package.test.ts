import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, test} from 'vitest';
import {VERSION} from '../src';

const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')) as {
    name: string;
    version: string;
    license: string;
    main: string;
    types: string;
    files: string[];
    exports: unknown;
    dependencies?: Record<string, string>;
    scripts: Record<string, string>;
    repository: {url: string};
    homepage: string;
    bugs: {url: string};
    publishConfig: {access: string; provenance: boolean};
};

describe('package.json (AC5)', () => {
    test('VERSION equals the package version', () => {
        expect(VERSION).toBe(pkg.version);
    });

    test('no install-time lifecycle script', () => {
        for (const script of ['preinstall', 'install', 'postinstall', 'prepare']) {
            expect(pkg.scripts[script], script).toBeUndefined();
        }
    });

    test('public, MIT, linked back to the repository, no runtime dependencies', () => {
        expect(pkg.name).toBe('@adperfect/boostmail-api');
        expect(pkg.license).toBe('MIT');
        expect(pkg.publishConfig).toEqual({access: 'public', provenance: true});
        expect(pkg.repository.url).toBe('git+https://github.com/eranbetzalel/boostmail-api.git');
        expect(pkg.homepage).toBe('https://github.com/eranbetzalel/boostmail-api#readme');
        expect(pkg.bugs.url).toBe('https://github.com/eranbetzalel/boostmail-api/issues');
        expect(pkg.dependencies ?? {}).toEqual({});
        expect(pkg.main).toBe('dist/index.js');
        expect(pkg.types).toBe('dist/index.d.ts');
        expect(pkg.files).toEqual(['dist']);
        expect(pkg.exports).toEqual({
            '.': {types: './dist/index.d.ts', default: './dist/index.js'},
            './package.json': './package.json',
        });
    });
});
