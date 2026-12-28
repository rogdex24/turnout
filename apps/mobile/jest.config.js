/** @type {import('jest').Config} */
module.exports = {
  preset: "jest-expo",
  // Reanimated's and Worklets' own files for Jest instead of their native ones.
  resolver: "react-native-reanimated/jest/resolver",
  roots: ["<rootDir>/src", "<rootDir>/config", "<rootDir>/modules"],
  testMatch: ["**/*.test.ts", "**/*.test.tsx"],
  // Longer than one `waitFor` (jest.setup.ts), so a wait that fails says what it waited for.
  testTimeout: 20_000,
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "\\.css$": "<rootDir>/jest/styleMock.js",
    // The contract package is TypeScript that imports its own files as `./x.js` (NodeNext style); Jest finds `./x.ts` without the suffix.
    "^(\\.{1,2}/.*)\\.js$": "$1",
    // The PostHog SDK asks for a file that only version 7 of Babel's runtime has, and the hoisted copy is version 8. Metro falls back to
    // Expo's copy by itself; Jest has to be told.
    "^@babel/runtime/regenerator$": require.resolve("@babel/runtime/regenerator", { paths: [require.resolve("expo/package.json")] }),
  },
  // jest-expo's pattern, plus uniwind (TypeScript source) and FlashList (ES modules), which Jest has to compile.
  transformIgnorePatterns: [
    "/node_modules/(?!(.pnpm/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@sentry/.*|native-base|react-native-svg|@shopify/flash-list|uniwind|standard-navigation|@turnout/.*))",
    "/node_modules/react-native-reanimated/plugin/",
  ],
};
