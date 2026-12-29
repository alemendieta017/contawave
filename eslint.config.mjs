import js from '@eslint/js';
import globals from 'globals';
import sonarjs from 'eslint-plugin-sonarjs';
import tseslint from 'typescript-eslint';

const BACKEND_SRC_IMPORT_PATTERNS = [
  {
    group: ['@/*'],
    message: 'Use relative imports inside backend/src/; alias @/* is reserved for backend/test/.',
  },
];

const DOMAIN_IMPORT_PATHS = [
  {
    name: 'typeorm',
    message: 'domain/ must remain 100% pure TypeScript without TypeORM.',
  },
];

const DOMAIN_IMPORT_PATTERNS = [
  ...BACKEND_SRC_IMPORT_PATTERNS,
  {
    group: ['@nestjs/*'],
    message: 'domain/ must remain framework-agnostic (no @nestjs/*).',
  },
  {
    group: [
      '**/application/**',
      '../application/**',
      '../../application/**',
      '../../../application/**',
      '**/infrastructure/**',
      '../infrastructure/**',
      '../../infrastructure/**',
      '../../../infrastructure/**',
      '*.entity',
      '**/*.entity',
    ],
    message: 'domain/ must not depend on application/, infrastructure/, or TypeORM entities.',
  },
];

const APP_IMPORT_PATHS = [
  {
    name: 'typeorm',
    message: 'application/ must not depend on typeorm; use ports and TransactionManager.',
  },
  {
    name: '@nestjs/typeorm',
    message: 'application/ must not depend on @nestjs/typeorm.',
  },
  {
    name: '@nestjs/common',
    importNames: [
      'BadRequestException',
      'NotFoundException',
      'UnauthorizedException',
      'ConflictException',
      'ForbiddenException',
      'InternalServerErrorException',
      'HttpException',
    ],
    message: 'Throw DomainException subclasses in application/, not NestJS HTTP exceptions.',
  },
];

const APP_IMPORT_PATTERNS = [
  ...BACKEND_SRC_IMPORT_PATTERNS,
  {
    group: [
      '**/infrastructure/**',
      '../infrastructure/**',
      '../../infrastructure/**',
      '../../../infrastructure/**',
      '../../../../infrastructure/**',
      '*.entity',
      '**/*.entity',
    ],
    message: 'application/ must not depend on infrastructure/ or TypeORM entities.',
  },
];

const MAPPER_IMPORT_PATTERNS = [
  {
    group: [
      'typeorm',
      '@nestjs/*',
      '**/repositories/**',
      '**/ports/**',
      '**/use-cases/**',
      '**/services/**',
      '../repositories/**',
      '../../repositories/**',
      '../../../repositories/**',
      '../ports/**',
      '../../ports/**',
      '../use-cases/**',
      '../../use-cases/**',
      '../services/**',
      '../../services/**',
      '**/*.repository',
      '**/*.port',
      '**/*.use-case',
      '**/*.service',
    ],
    message:
      'mappers/ must remain 100% pure synchronous projections (no repositories, ports, use-cases, services, TypeORM, or NestJS).',
  },
];

const MAPPER_SYNTAX_SELECTORS = [
  {
    selector: 'FunctionDeclaration[async=true]',
    message: 'mappers/ must be synchronous; async functions are forbidden.',
  },
  {
    selector: 'FunctionExpression[async=true]',
    message: 'mappers/ must be synchronous; async functions are forbidden.',
  },
  {
    selector: 'ArrowFunctionExpression[async=true]',
    message: 'mappers/ must be synchronous; async functions are forbidden.',
  },
  {
    selector: 'MethodDefinition[value.async=true]',
    message: 'mappers/ must be synchronous; async methods are forbidden.',
  },
  {
    selector: 'ThrowStatement',
    message: 'mappers/ must not throw exceptions; validate and throw in use-cases/ or services/.',
  },
  {
    selector: "NewExpression[callee.name='Date']",
    message: 'mappers/ must not call new Date(); pass explicit timestamps or ISO strings.',
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'mappers/ must not call Date.now(); pass explicit timestamps.',
  },
  {
    selector: "CallExpression[callee.name='getTodayIsoDate']",
    message: 'mappers/ must not call getTodayIsoDate(); pass explicit todayIso.',
  },
];

const LOOSE_FILE_SELECTOR = {
  selector: 'Program',
  message:
    'Place files inside canonical domain/ or application/ subfolders (models, calculators, exceptions, repositories, utils, use-cases, services, mappers, helpers, adapters, ports).',
};

const CREDIT_CARD_TOLERANCE_SELECTOR = {
  selector: 'Literal[value=0.0001]',
  message: 'Use CREDIT_CARD_BALANCE_TOLERANCE from @sistema-contable/shared instead of 0.0001.',
};

const FRONTEND_INPUT_MODE_SELECTOR = {
  selector:
    "JSXOpeningElement[name.name='input']:has(JSXAttribute[name.name='type'][value.value='number']):not(:has(JSXAttribute[name.name='inputMode']))",
  message:
    'Numeric <input type="number"> must specify inputMode ("numeric" or "decimal") per AGENTS.md §3.3.',
};

const ORIGIN_OWNERSHIP_SYNTAX_SELECTORS = [
  {
    selector:
      "BinaryExpression[operator='!=='][left.property.name='originModule'][right.value='BALANCE_ADJUSTMENT']",
    message:
      'Use isSubledgerManagedOrigin() or getSubledgerOriginMeta() from @sistema-contable/shared instead of duplicating originModule ownership checks.',
  },
  {
    selector:
      "BinaryExpression[operator='!='][left.property.name='originModule'][right.value='BALANCE_ADJUSTMENT']",
    message:
      'Use isSubledgerManagedOrigin() or getSubledgerOriginMeta() from @sistema-contable/shared instead of duplicating originModule ownership checks.',
  },
  {
    selector:
      "BinaryExpression[operator='!=='][left.name='originModule'][right.value='BALANCE_ADJUSTMENT']",
    message:
      'Use isSubledgerManagedOrigin() or getSubledgerOriginMeta() from @sistema-contable/shared instead of duplicating originModule ownership checks.',
  },
  {
    selector:
      "BinaryExpression[operator='!='][left.name='originModule'][right.value='BALANCE_ADJUSTMENT']",
    message:
      'Use isSubledgerManagedOrigin() or getSubledgerOriginMeta() from @sistema-contable/shared instead of duplicating originModule ownership checks.',
  },
];

const DOMAIN_ENUM_SYNTAX_SELECTORS = [
  {
    selector:
      'TSPropertySignature[key.name=/^(systemRole|originModule|controlType)$/] TSStringKeyword',
    message:
      'Use strict shared enum types (SystemRole, TransactionOriginModule, ControlAccountType) from @sistema-contable/shared instead of raw string in domain models.',
  },
  {
    selector:
      'PropertyDefinition[key.name=/^(systemRole|originModule|controlType)$/] TSStringKeyword',
    message:
      'Use strict shared enum types (SystemRole, TransactionOriginModule, ControlAccountType) from @sistema-contable/shared instead of raw string in domain models.',
  },
];

const FRONTEND_ORIGIN_SWITCH_SELECTORS = [
  {
    selector: "SwitchStatement[discriminant.property.name='originModule']",
    message:
      'Use getSubledgerOriginMeta() from @sistema-contable/shared instead of switching on originModule in frontend.',
  },
  {
    selector: "SwitchStatement[discriminant.name='originModule']",
    message:
      'Use getSubledgerOriginMeta() from @sistema-contable/shared instead of switching on originModule in frontend.',
  },
];

const DTO_IMPORT_PATTERNS = [
  ...BACKEND_SRC_IMPORT_PATTERNS,
  {
    group: [
      '**/domain/repositories/**',
      '**/application/use-cases/**',
      '**/application/services/**',
      '**/persistence/**',
      '**/*.entity',
    ],
    message: 'DTOs must not depend on repositories, use-cases, services, or persistence entities.',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.next/**',
      '**/.next_local/**',
      '**/coverage/**',
      'frontend/next-env.d.ts',
      'playwright-report/**',
      'test-results/**',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  sonarjs.configs.recommended,

  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },

  // Environment globals
  {
    files: ['**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.node },
    },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['backend/**/*.ts', 'shared/**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },
  {
    files: ['frontend/**/*.{ts,tsx}', 'e2e/**/*.ts'],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: ['playwright.config.ts'],
    languageOptions: {
      globals: { ...globals.node },
    },
  },

  // Strict no-explicit-any in production source across all 3 workspaces
  {
    files: [
      'shared/src/**/*.ts',
      'backend/src/**/*.ts',
      'frontend/src/**/*.ts',
      'frontend/src/**/*.tsx',
    ],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },

  // Backend src base guardrails
  {
    files: ['backend/src/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: BACKEND_SRC_IMPORT_PATTERNS }],
      'no-restricted-syntax': ['error', ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS],
    },
  },

  // Forbid loose files directly under domain/ or application/ roots
  {
    files: [
      'backend/src/*/domain/*.ts',
      'backend/src/shared/domain/*.ts',
      'backend/src/*/application/*.ts',
      'backend/src/shared/application/*.ts',
    ],
    rules: {
      'no-restricted-syntax': ['error', LOOSE_FILE_SELECTOR, ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS],
    },
  },

  // Domain layer purity (composable with backend/src)
  {
    files: ['backend/src/*/domain/**/*.ts', 'backend/src/shared/domain/**/*.ts'],
    ignores: [
      'backend/src/*/domain/*.ts',
      'backend/src/shared/domain/*.ts',
      'backend/src/credit-cards/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: DOMAIN_IMPORT_PATHS,
          patterns: DOMAIN_IMPORT_PATTERNS,
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
        ...DOMAIN_ENUM_SYNTAX_SELECTORS,
      ],
    },
  },

  // Domain layer imports for credit-cards & loose domain files (rules composed elsewhere)
  {
    files: [
      'backend/src/credit-cards/domain/**/*.ts',
      'backend/src/*/domain/*.ts',
      'backend/src/shared/domain/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: DOMAIN_IMPORT_PATHS,
          patterns: DOMAIN_IMPORT_PATTERNS,
        },
      ],
    },
  },

  // Application layer boundary (composable with backend/src)
  {
    files: ['backend/src/*/application/**/*.ts', 'backend/src/shared/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: APP_IMPORT_PATHS,
          patterns: APP_IMPORT_PATTERNS,
        },
      ],
    },
  },

  // Pure application mappers (spreads APP rules + MAPPER rules — zero wipeout!)
  {
    files: [
      'backend/src/*/application/mappers/**/*.ts',
      'backend/src/shared/application/mappers/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: APP_IMPORT_PATHS,
          patterns: [...APP_IMPORT_PATTERNS, ...MAPPER_IMPORT_PATTERNS],
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...MAPPER_SYNTAX_SELECTORS,
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
      ],
    },
  },

  // Pure persistence mappers (spreads BACKEND_SRC rules + MAPPER rules — zero wipeout!)
  {
    files: [
      'backend/src/*/infrastructure/persistence/mappers/**/*.ts',
      'backend/src/shared/infrastructure/persistence/mappers/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'typeorm',
              message: 'persistence mappers must remain pure without importing typeorm.',
            },
          ],
          patterns: [...BACKEND_SRC_IMPORT_PATTERNS, ...MAPPER_IMPORT_PATTERNS],
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...MAPPER_SYNTAX_SELECTORS,
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
      ],
    },
  },

  // DTO boundary (composable with backend/src)
  {
    files: ['backend/src/*/infrastructure/http/dto/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: DTO_IMPORT_PATTERNS,
        },
      ],
    },
  },

  // Credit cards tolerance guardrail (composable with loose-file and mapper rules — zero wipeout!)
  {
    files: ['backend/src/credit-cards/**/*.ts'],
    ignores: [
      'backend/src/credit-cards/domain/*.ts',
      'backend/src/credit-cards/application/*.ts',
      'backend/src/credit-cards/application/mappers/**/*.ts',
      'backend/src/credit-cards/infrastructure/persistence/mappers/**/*.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        CREDIT_CARD_TOLERANCE_SELECTOR,
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
        ...DOMAIN_ENUM_SYNTAX_SELECTORS,
      ],
    },
  },
  {
    files: ['backend/src/credit-cards/domain/*.ts', 'backend/src/credit-cards/application/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        LOOSE_FILE_SELECTOR,
        CREDIT_CARD_TOLERANCE_SELECTOR,
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
        ...DOMAIN_ENUM_SYNTAX_SELECTORS,
      ],
    },
  },
  {
    files: [
      'backend/src/credit-cards/application/mappers/**/*.ts',
      'backend/src/credit-cards/infrastructure/persistence/mappers/**/*.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...MAPPER_SYNTAX_SELECTORS,
        CREDIT_CARD_TOLERANCE_SELECTOR,
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
      ],
    },
  },

  // Forbid test files inside backend/src/
  {
    files: ['backend/src/**/*.spec.ts', 'backend/src/**/*.e2e-spec.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Program',
          message:
            'Test files (*.spec.ts / *.e2e-spec.ts) are forbidden inside backend/src/. Place all tests in backend/test/.',
        },
      ],
    },
  },

  // Frontend UI guardrails
  {
    files: ['frontend/src/**/*.ts'],
    ignores: ['frontend/src/tests/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
        ...FRONTEND_ORIGIN_SWITCH_SELECTORS,
      ],
    },
  },
  {
    files: ['frontend/src/**/*.tsx'],
    ignores: ['frontend/src/tests/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        FRONTEND_INPUT_MODE_SELECTOR,
        CREDIT_CARD_TOLERANCE_SELECTOR,
        ...ORIGIN_OWNERSHIP_SYNTAX_SELECTORS,
        ...FRONTEND_ORIGIN_SWITCH_SELECTORS,
      ],
    },
  },

  // Non-legacy exceptions ONLY: test fixtures, seeds, migrations
  {
    files: [
      '**/*.spec.ts',
      '**/*.e2e-spec.ts',
      '**/*.test.ts',
      '**/*.test.tsx',
      'backend/test/**/*.ts',
      'frontend/src/tests/**/*.ts',
      'frontend/src/tests/**/*.tsx',
    ],
    languageOptions: {
      globals: { ...globals.jest },
    },
    rules: {
      'sonarjs/no-hardcoded-passwords': 'off',
      'sonarjs/no-hardcoded-ip': 'off',
      'sonarjs/pseudo-random': 'off',
      'sonarjs/no-nested-conditional': 'off',
      'sonarjs/no-nested-functions': 'off',
      'sonarjs/cognitive-complexity': 'off',
      'sonarjs/no-duplicate-string': 'off',
      'sonarjs/assertions-in-tests': 'error',
    },
  },
  {
    files: [
      'backend/src/shared/infrastructure/database/seeds/**/*.ts',
      'backend/src/shared/infrastructure/database/migrations/**/*.ts',
    ],
    rules: {
      'sonarjs/cognitive-complexity': 'off',
      'sonarjs/no-nested-conditional': 'off',
      'sonarjs/no-hardcoded-passwords': 'off',
    },
  },
  {
    files: ['**/*.config.{js,cjs}'],
    rules: {
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
);
