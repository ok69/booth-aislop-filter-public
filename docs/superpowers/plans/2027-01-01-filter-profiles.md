# 目的別フィルタープロファイル Implementation Plan

> Required: TDD, shared data-only policy, local verification before push.

**Goal:** LLMに設定例を渡して好みのJSONを作り、PC・スマホで複数の目的別フィルターを切替可能にする。
**Architecture:** 共通filter-profile.jsで型・範囲と文字列照合を実装。設定は端末内、プロファイル未選択なら既存動作。filter-profile-ui.jsはJSONの貼付・ファイル選択・書き出し・保存・切替・削除。商品一覧は既存判定に目的条件を追加し、OFFと明示復元・手動非表示を最優先。モデル/API設定、投票、ショップ非表示は別のまま。
**Tech Stack:** vanilla JS, Chrome MV3, Userscripts/Violentmonkey, Node tests, browser fixture.

## Contract
mirusig-filter-profile-v1; name; rules R1-R7 bool; r6Threshold 2..30; borderlineBehavior badge/hide; includeCategories/excludeCategories exact normalized; includeKeywords/excludeKeywords literal case/fold normalized title/category. Each list OR, include conditions AND, exclusions win. Missing fields do not cause spurious exclusion. Unknown fields and executable strings/functions not interpreted; JSON only. Name collision explicit replacement, up to 20 profiles. Default profile is existing settings, samples not activated automatically. Active profile strength changes only active profile; baseline unchanged. Global manual overrides/blocks remain global; profile import never creates votes. No cross-device background sync, privacy keys or data transmitted. JSON import/export transfers only profile. No model backend changes.

- [x] Core: schema and literal purpose conditions; tests invalid data/precedence/roundtrip.
- [x] Chrome: local profile storage, basic-settings manager, in-list selector, profile precedence and model requests. Regression + fixture.
- [x] Mobile: same manager, existing GM settings preserved, shared rule application, strength selection, one instance. Regression + upgrade fixture.
- [x] Documentation: schema sample and LLM prompt, real browser evidence; candidate only, no release pointer update until reviewed.
