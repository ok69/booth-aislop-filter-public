# Binary preference and local shop-list exchange candidate (2027-01-01 JST)

Base: public candidate dcd3e6f52cbfb9511723665dd85e457efb338a3e.
- Visible preference choices: あり / なし. No click = no vote; click selected choice again = cancel. Legacy preference-v1 uncertain entries remain exportable and are not counted as confirmed votes; direct new uncertain writes are rejected. Manual hide/restore and model uncertainty are separate.
- Dedicated local blocklist JSON export/import (mirusig-blocklist-v1; accepts legacy 0.3.0 label export's stable shop keys only). Preview and explicit confirm; additive update; existing entries/individual restoration exceptions for existing blocks are retained, while newly blocked shops revoke matching old restoration exceptions. Invalid files reject atomically, name-only legacy entries ignored, no votes or manual labels produced, no BOOTH account requests.
- No new permission, backend, personal learning, external transfers, or new site behavior. Initial release still uses existing rule controls.

Verification:
- Exact base 44 files verified via Git blob SHA; baseline npm test 14 rule + 68 Node checks passed.
- New tests first failed on baseline as expected. After implementation, npm test 14 rule + 73 Node checks passed (87 total, 0 failures). JS and fixture inline scripts syntax-checked, git diff --check passed.
- Browser fixtures updated for two buttons/cancellation and blocklist preview/confirm/export/rejection. Browser run blocked by installed Chromium launcher exit 127: browser executable missing. These GUI checks and actual BOOTH browser acceptance are not marked passed.
- Store submission, main merge and package installation not performed. No user data or credentials in this candidate.
