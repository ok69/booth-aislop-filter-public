# Windows browser fixture acceptance — binary candidate

Candidate code commit 2495cd31afbf3c94728bd8d16b87eb8ca597bfc9; verified fresh isolated checkout with clean git status. Windows Edge 159.0.4402.78, Node 24.18.0. Each fixture used a dedicated temporary browser profile. No real BOOTH access, existing browser profile, live votes, external model, store submission, or main update.

- `npm test`: rule 14/14 plus Node 73/73, total 87/87, exit 0.
- `npm run test:browser` with CHROME_PATH set to installed Edge: exit 0.

| Fixture | Pass |
|---|---:|
| fixture | 10/10 |
| fixture-model | 12/12 |
| fixture-manual | 23/23 |
| fixture-judgment | 8/8 |
| fixture-cache-generation | 8/8 |
| fixture-layout | 5/5 |
| fixture-bottom | 17/17 |
| fixture-options | 14/14 |
| fixture-preference-file | 10/10 |
| **Total** | **107/107** |

Verified: two accessible choices; selecting, switching and canceling vote without hiding; existing BOOTH-like favorite width preserved; buttons fit 170px synthetic card; blocklist preview explicit import, round-trip export excluding votes, invalid key rejection; compact catalog, original position, scroll stability, two batches and OFF/ON. All data in the fixtures are synthetic. This resolves the missing cloud Chromium binary limitation for fixtures only. Genuine BOOTH browsing and owner visual acceptance remain outstanding.

The candidate ZIP contained 18 extension runtime files, version 0.3.0, 61,145 bytes, SHA-256 5cdfb38cb8bbb6584232fbdf06d7ea09c40042aaa873d3ad90046730d7576ebe; archive integrity and manifest references checked in cloud from this same source tree. Not submitted.
