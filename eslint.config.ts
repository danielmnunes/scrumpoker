import js from '@eslint/js'
import { globalIgnores } from 'eslint/config'
import skipFormatting from 'eslint-config-prettier/flat'
import pluginOxlint from 'eslint-plugin-oxlint'
import svelte from 'eslint-plugin-svelte'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import svelteConfig from './svelte.config.js'

export default tseslint.config(
  {
    name: 'app/files-to-lint',
    files: ['**/*.{js,mjs,cjs,ts,mts,svelte}'],
  },

  globalIgnores([
    '**/dist/**',
    '**/.wrangler/**',
    '**/node_modules/**',
    '**/worker-configuration.d.ts',
  ]),

  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs.recommended,

  {
    files: ['src/**/*.{ts,svelte}', '**/*.svelte'],
    languageOptions: {
      globals: globals.browser,
    },
  },

  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: ['.svelte'],
        parser: tseslint.parser,
        svelteConfig,
      },
    },
  },

  {
    files: ['worker/**/*.{ts,mjs}', 'shared/**/*.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },

  ...pluginOxlint.buildFromOxlintConfigFile('.oxlintrc.json'),

  skipFormatting,
)
