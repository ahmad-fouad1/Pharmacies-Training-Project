# Verification notes

`npm test` runs the dependency-free smoke suite. It checks TypeScript/TSX syntax for every source file, confirms all MVP pages/routes exist, checks the frontend API contract against the extracted backend starter API list, checks progress checkpoint/completion event mechanics, and executes the demo workflow store for assignment duplication, progress completion and course/lesson creation.

`npm run test:ui` is the optional browser-component suite entry point after dependencies are installed. Visual/browser interaction against a real YouTube iframe still requires a browser environment with external network access.
