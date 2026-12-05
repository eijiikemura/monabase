# Legacy glob compatibility

Development-only bridge for the callback / `util.promisify`, `.sync` and
`.hasMagic` calls used by ASAR and legacy rimraf. File traversal, pattern
matching and ignore handling use upstream glob 14.0.6, including the fix for
GHSA-c6wh-w8c3-cv3g. Modern rimraf consumers retain the official glob 14.0.6 package directly;
the bridge also forwards modern exports for compatible callers.

This is not a full glob 7 replacement: legacy event-emitter constructors and
obsolete options are not emulated. Add consumer tests before expanding usage.
The bridge is excluded from desktop runtime dependencies.
