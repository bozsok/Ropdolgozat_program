const js = require('@eslint/js');
const globals = require('globals');

const sharedRules = {
  ...js.configs.recommended.rules,
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-unused-vars': ['warn', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
  'no-useless-assignment': 'warn',
  'no-useless-escape': 'warn',
  'no-extra-boolean-cast': 'warn',
  'preserve-caught-error': 'warn',
  'no-control-regex': 'off'
};

module.exports = [
  {
    ignores: [
      'node_modules/**',
      'data/**',
      'scratch/**',
      'Source/**'
    ]
  },
  {
    files: ['server.js', 'config.js', 'eslint.config.js', 'src/**/*.js', 'test/**/*.js'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'commonjs',
      globals: {
        ...globals.node
      }
    },
    rules: sharedRules
  },
  {
    files: ['public/js/**/*.js'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...globals.browser,
        io: 'readonly',
        escapeHtml: 'readonly',
        formatCode: 'readonly',
        stripFormatting: 'readonly',
        serializeRichEditorToMarkdown: 'readonly',
        normalizeOptionItem: 'readonly',
        resolveAbcdOptionValueClient: 'readonly',
        parseMultiAnswerValues: 'readonly',
        renderAnswerDisplayHtml: 'readonly',
        formatTime: 'readonly',
        getUrlParam: 'readonly',
        showToast: 'readonly',
        syncBodyScrollLock: 'readonly',
        openModal: 'readonly',
        closeModal: 'readonly'
      }
    },
    rules: {
      ...sharedRules,
      'no-redeclare': 'off'
    }
  }
];
