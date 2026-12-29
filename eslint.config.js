import js from '@eslint/js';
import vitest from '@vitest/eslint-plugin';
import importPlugin from 'eslint-plugin-import-x';
import globals from 'globals';

export default [
  // Base configuration for all files
  {
    files: ['**/*.js', '**/*.cjs', '**/*.mjs', '**/*.ts', '**/*.tsx'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.es2022,
        ...globals.node,
        process: 'readable',
      },
    },
    plugins: {
      import: importPlugin,
    },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': ['warn', { vars: 'all', args: 'after-used', ignoreRestSiblings: true }],
      'import/order': [
        'warn',
        {
          groups: [
            'builtin', // Node.js built-in modules
            'external', // npm packages
            'internal', // Internal modules
            'parent', // Parent directories
            'sibling', // Same directory
            'index', // Index files
          ],
          'newlines-between': 'never',
          alphabetize: {
            order: 'asc',
            caseInsensitive: true,
          },
        },
      ],
      'brace-style': ['error', 'stroustrup', { allowSingleLine: false }],
      curly: ['error', 'all'],
      'no-restricted-imports': ['error', { name: 'fastembed', message: 'Use loadFastEmbed() from fastembed-loader.js.' }],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportExpression',
          message: 'Dynamic imports are not allowed. Use static imports instead.',
        },
      ],
    },
  },

  // Override for ESLint config files
  {
    files: ['eslint.config.js'],
    languageOptions: {
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
  },

  // Override for test files and test utilities
  {
    files: ['**/*.test.js', '**/*.test.ts', '**/setupTests.js', '**/test-utils/**/*.js'],
    plugins: {
      vitest,
    },
    languageOptions: {
      globals: {
        ...vitest.environments.env.globals,
        // Custom test helpers defined in setupTests.js
        createMockEmbedding: 'readonly',
        createMockStats: 'readonly',
        mockConsole: 'readonly',
        mockConsoleSelective: 'readonly',
      },
    },
    rules: {
      ...vitest.configs.recommended.rules,
      'vitest/no-conditional-expect': 'off',
      'no-restricted-imports': 'off',
    },
  },

  // Ignore patterns
  {
    ignores: ['docs/**', 'dist/**', 'build/**', '**/*.d.ts', '.claude/worktrees/**'],
  },
];
