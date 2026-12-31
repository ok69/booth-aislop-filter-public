# Listing route candidate — Windows, 2027-01-01 JST

Base: public binary-release candidate 63cc08cd1bf59f4e0ea415d315abaf2110aed6c2 (runtime 2495cd3).
- Extend content-script path matches only on the existing BOOTH host: Japanese category listings, /ja/search/*, exact /ja/items with or without query. Product-detail /ja/items/<id>, other hosts and account pages remain outside scope.
- Additional pathname guard; no host permission, external model, data-transfer, account operation, or scoring rule added.
- Popup help and extension README updated. Research model changes are not in this release.

Verification:
- New tests fail on baseline for missing manifest routes and guard; implementation passes both.
- npm test: rules 14/14 + Node 75/75 = 89/89, exit 0; Windows Edge existing nine synthetic browser fixtures 107/107, exit 0.
- Anonymous public HTML, prior to browser smoke: keyword search and tag listing HTTP 200 each; 60 unique product cards, title selectors 60/60, shop selectors 60/60, one list container each.
- Actual MV3 loaded in isolated headless Windows Edge profile, logged-out, no model keys, default configuration, no user vote or account action: keyword search 60 cards and extension panel present; tag search 60 cards and panel present; one product-detail control page has 19 recommendation cards, panel absent. Exit 0 for all three; no access-denial indicators. This verifies injection/absence and visible DOM only, not complete live interaction/visual acceptance.
- UTF-8 check and git diff --check pass. Release ZIP: 18 runtime files, 62,182 bytes, SHA-256 adcf93109c5f8022e429075daf2c75cd9d1a57f4bb9574f84a69b528066bf966; root manifest, references, and archive integrity verified. No test files, credentials, raw BOOTH data or owner data in package.
- Chrome Web Store submission, main merge, final human visual acceptance not performed.
