import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

// core, render, style-packs and the endpoint must run on Cloudflare Workers (and the
// shared packages on Node too), so
// Node-only modules and globals are banned there. All I/O is injected.
const NODE_ONLY_MODULES = ['fs', 'path', 'os', 'child_process', 'buffer', 'process', 'crypto'];

const runtimeNeutralRules = {
  'no-restricted-imports': [
    'error',
    {
      patterns: [
        { group: ['node:*'], message: 'Shared packages must not use Node-only APIs.' },
        ...NODE_ONLY_MODULES.map((name) => ({
          group: [name, `${name}/*`],
          message: 'Shared packages must not use Node-only APIs.',
        })),
      ],
    },
  ],
  'no-restricted-globals': [
    'error',
    ...['process', 'Buffer', 'require', '__dirname', '__filename', 'global'].map((name) => ({
      name,
      message: 'Shared packages must not use Node-only globals.',
    })),
  ],
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      'coverage/**',
      '**/.next/**',
      'apps/web/out/**',
      'apps/endpoint/.assets/**',
      '**/next-env.d.ts',
      '.claude/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: [
      'packages/core/src/**/*.ts',
      'packages/render/src/**/*.ts',
      'packages/style-packs/src/**/*.ts',
      'apps/endpoint/src/**/*.ts',
    ],
    rules: runtimeNeutralRules,
  },
  {
    files: ['**/*.js'],
    ...tseslint.configs.disableTypeChecked,
  },
  prettier,
);
