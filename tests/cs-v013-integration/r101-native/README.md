# R101 isolated native dependency validation

Only run in the existing `mmhvault-cs-admin-staging` branch deploy `guest-support-r94-browser-preview`. The build script refuses any other site or deployment context. No service activation, authentication, production credentials, or database operation is performed.

The test uses Node 22, an isolated npm registry configuration, the exact sharp version 0.35.6, a generated lockfile, an integrity-checked `npm ci`, dependency audit, and synthetic image fixtures. The separate user and global npm config files prevent npm's duplicate-config loading error. A successful deployment publishes only `r101-native/package-lock.json` and `r101-native/result.json` as build evidence. Failed builds do not replace the last ready preview. Keep release approvals closed until results and the exact lock are independently verified.
