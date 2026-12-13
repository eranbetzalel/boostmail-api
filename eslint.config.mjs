import js from '@eslint/js';
import {defineConfig} from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
    {ignores: ['dist/', 'src/generated/', 'node_modules/', '.superpowers/']},
    js.configs.recommended,
    ...tseslint.configs.recommendedTypeChecked,
    {
        languageOptions: {parserOptions: {projectService: true, tsconfigRootDir: import.meta.dirname}},
        rules: {
            'quotes': ['error', 'single', {avoidEscape: true}],
            'semi': ['error', 'always'],
            'indent': ['error', 4, {SwitchCase: 1}],
            'no-trailing-spaces': 'error',
        },
    },
    {files: ['**/*.mjs'], ...tseslint.configs.disableTypeChecked},
    {files: ['**/*.mjs'], languageOptions: {globals: {console: 'readonly', process: 'readonly'}}},
);
