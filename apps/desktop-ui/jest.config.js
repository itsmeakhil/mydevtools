/**
 * Framework-neutral Jest config.
 *
 * Was `next/jest`, which existed only to hand Jest Next's SWC transform and
 * its `.env`/alias handling. The aliases are three lines of moduleNameMapper
 * (below) and nothing in the suite reads `.env`, so transpiling with SWC
 * directly drops the dependency on the framework.
 *
 * SWC rather than the already-installed ts-jest: TypeScript refuses to
 * downlevel `import.meta.url` to CommonJS (TS1343), which the comlink worker
 * hooks under components/api-client/workers use to locate their worker files.
 * SWC rewrites it, so those suites keep loading.
 *
 * Types are not checked here — that is `tsc --noEmit`'s job, and paying for it
 * twice would slow every run.
 */
const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testEnvironment: 'jest-environment-node',
  transform: {
    '^.+\\.(t|j)sx?$': [
      '@swc/jest',
      {
        jsc: {
          parser: { syntax: 'typescript', tsx: true },
          transform: { react: { runtime: 'automatic' } },
          target: 'es2022',
        },
        module: { type: 'commonjs' },
      },
    ],
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    // react-router v8 is ESM-only ("type": "module", no CJS build). Jest
    // classifies it from package.json, so no transform can make it requirable
    // from this CJS suite — see the header of the stub for what that costs.
    '^react-router$': '<rootDir>/test/stubs/react-router.tsx',
    // marked ships ESM only as its main entry; jest (CJS) loads the UMD build.
    '^marked$': '<rootDir>/node_modules/marked/lib/marked.umd.js',
  },
  testMatch: [
    '**/__tests__/**/*.test.ts',
    '**/__tests__/**/*.test.tsx',
  ],
  // next/jest ignored these by default; without it, jest tries to collect from
  // the build output and node_modules.
  testPathIgnorePatterns: ['/node_modules/', '/.next/', '/out/'],
  transformIgnorePatterns: ['/node_modules/'],
}

module.exports = customJestConfig
