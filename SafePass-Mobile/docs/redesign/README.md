# SafePass design system

Use the palettes in `theme/tokens.js` and the current appearance from `theme/ThemeProvider.jsx`. Night anchors headers, Runway is for primary controls, and Beacon highlights urgent actions and active navigation. Use the shared status colors for access, warning and information states. Existing surfaces can keep their legacy palette while being migrated.

Use `ScreenHeader` for page identity, `Button` for actions, `StatusPill` for status, `ListRow` for summaries, `RecordTime` for tabular timestamps and `PassCard` for campus passes. System, Light and Dark share one device preference. Fonts fall back without blocking startup.

Keep route parameters, storage keys, permissions, API contracts and physical reader behavior intact. Use `localDateKey` for local date-only filters. Keep labels visible, identify icon-only actions, allow keyboard operation and keep touch targets at least 44 pixels. Review changes on web and mobile widths.

Run `node scripts/checkRawColors.cjs` to catch additions and `node scripts/checkRawColors.cjs --all` to list the remaining raw-color inventory. The baseline records existing exceptions by file and value. Reduce it as each screen is migrated. The print stylesheet and generated assets are outside the check.

Use local fixtures for browser QA. Validate camera, NFC, biometrics, notifications and Android APK updates on installed test builds before release.
