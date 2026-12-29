module.exports = {
  preset: 'ts-jest',
  testEnvironment: '@happy-dom/jest-environment',
  testMatch: ['**/tests/**/*.test.ts', '**/tests/**/*.test.tsx'],
  transform: {
    '^.+\\.(ts|tsx)$': ['ts-jest', { tsconfig: { jsx: 'react-jsx', rootDir: '.' } }],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '\\.(css|less|scss|sass)$': '<rootDir>/src/tests/__mocks__/styleMock.ts',
  },
  collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/tests/**', '!src/types/**', '!src/**/*.d.ts'],
  coverageDirectory: './coverage',
  coverageThreshold: {
    global: {
      statements: 80,
      branches: 80,
      functions: 80,
      lines: 80,
    },
  },
};
