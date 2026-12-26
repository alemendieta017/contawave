module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  roots: ['<rootDir>/test'],
  testRegex: '.*\\.(spec|e2e-spec)\\.ts$',
  transform: {
    '^.+\\.(t|j)s$': 'ts-jest',
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: [
    'src/**/*.(t|j)s',
    '!src/main.ts',
    '!src/**/*.module.ts',
    '!src/**/*.dto.ts',
    '!src/**/*.entity.ts',
    '!src/**/*.port.ts',
    '!src/**/*.repository.ts',
    '!src/shared/infrastructure/database/data-source.ts',
    '!src/shared/infrastructure/database/migrations/**',
    '!src/shared/infrastructure/database/seeds/**',
  ],
  coverageDirectory: './coverage',
  testEnvironment: 'node',
  testTimeout: 30000,
};
