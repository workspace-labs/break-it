# Test evidence

How break-it was tested, version by version and round by round. In the historical 0.1–0.4.0 build/review rounds,
the builder (Codex) built every round and an independent reviewer (Claude) re-ran the tests on a fresh clone,
tried to break it, and gave a verdict. Only the owner pushed or installed. The new 0.3.1 local audit below
records its own verification separately; Claude has not reviewed that patch yet.
The 0.4.0 section also records this merge; its independent review is pending.
Historical runs were on macOS. Windows results are recorded in the 0.9.0 Windows fix section.

## 0.8.0 — Family H, fix round 2 (2026-12-13)

Builder verification on macOS 27.2.1 arm64 at `f05d1cb`. Independent
re-review is pending. Each Node version ran `node --test --test-concurrency=2`
with a separate temporary directory and access to loopback and process metadata.

- Node 18.20.8 — 721 passed, 0 failed, 0 skipped in 201.41 s.
- Node 20.20.2 — 721 passed, 0 failed, 0 skipped in 195.59 s.
- Node 22.23.1 — 721 passed, 0 failed, 0 skipped in 200.60 s.

The 718 existing tests remain, with the long argument expectation updated
and the lost-supervisor refusal checked more closely. Three tests were added.
On Node 20.20.2, the original part log, process and Compose files passed
42/42 on `2733a7f`. With the revised tests against the old code, 40 passed
and five failed as expected. All five failures also reproduced with the final
tests in a separate archive of `2733a7f` and passed on all three runtimes.

- **N1** — checked the saved log and CLI output with a 20-character value
  embedded in words, a URL and two writes. Also tested live byte-by-byte
  capture, a pre-existing log, Unicode length, short sensitive words and
  readable settings. An extra Node 20 probe passed 144 split cases and
  12 direct reads.
- **N2** — after losing its supervisor the app stayed alive with no SIGTERM
  marker. Named stop and cleanup both gave its PID and manual recovery steps.
  Cleanup succeeded after the fixture exited.
- **N3** — the first change still rejected a leading comment after a UTF-8
  byte order mark. The final Compose tests passed 30/30 including that case.
  A separate source check allowed 81 comment cases and refused 135 others
  including real directives, quoted text and ambiguous blocks. Docker was
  stubbed. A real engine run belongs to independent review.
- **Shop demo** — Node 20.20.2, `node scripts/demo-shop.mjs`, 72.88 s.
  Both seals passed. **43 tried, 12 blocked, 31 got through** became
  **43 tried, 43 blocked, 0 got through**. Both rounds skipped H05 because
  the example has no Docker setup. Output matched `examples/shop-app-report.md`
  byte for byte after normalizing only the temporary escape filename's UUID.

## 0.8.0 — Family H and leak checks, fix round 1 (2026-12-13)

Builder verification on macOS 27.2.1 arm64. Independent review is pending.
The starting commit `377b022` passed 697/697 on Node 20.20.2 from an archive
using `node --test --test-concurrency=4` (82.90 s). Local servers and process
metadata require permission. A sandbox run without those permissions failed.

- **Full suite** with `node --test --test-concurrency=2` and a separate
  temporary directory per version on the code in `135db99`.
  - Node 18.20.8 — 718 passed, 0 failed, 0 skipped in 197.97 s.
  - Node 20.20.2 — 718 passed, 0 failed, 0 skipped in 191.79 s.
  - Node 22.23.1 — 718 passed, 0 failed, 0 skipped in 196.55 s.
- On the old implementation, 11 selected regressions failed as expected.
  They cover F1–F6 and G1–G4, including the missing version and demo results.
  A separate run with live synthetic processes confirmed the earlier-exit
  label, readable short settings, hidden password, HTTP 200 recovery and seal.
- Node 20.20.2, `node scripts/demo-shop.mjs --write`, **72.82 s**.
  Both seals passed. The generated report matched stdout byte for byte.
  Round 1 had **43 tried, 12 blocked, 31 findings**. Round 2 had **43 tried,
  43 blocked, 0 findings**. The original 23 finding blocks matched after
  normalizing the temporary run ID. Both rounds skipped H05 because the
  example has no Docker setup. H07 reads the example origin policy in source.
- Earlier four-worker runs showed 718/718 on Node 18, 716/718 on Node 20,
  and 717/718 on Node 22. The H02 recovery failure on 22 was reproduced with
  a pooled connection reset after resume. The example proxy now uses a fresh
  connection per request. An earlier Node 20 run detected that fixture edit
  during its seal check. A separate cleanup assertion in the malformed
  findings test on 20 failed once and passed alone. Its cause is unconfirmed.
  No seal, cleanup or timing assertion was relaxed.
- Docker lifecycle coverage used a local stub only. The real Docker check
  belongs to independent review. No Windows or Linux execution in this round.

## In one table

| Version | Rounds | Builder commits | Tests at the end | Reviewer verdicts |
|---|---|---|---|---|
| 0.1.0 | **3** (build + 2 fix rounds) | `d580967` → `84f1650` → `ffa8af6` | 75 / 75 | Changes required → Approved with comments → **Approved** |
| 0.2.0 | **1** (build) | `e9c72ff` | 110 / 110 | **Approved** first time |
| 0.3.0 | **3** (build + 2 fix rounds) | `2444790` → `b565245` → `9d4ae88` | 208 / 208 | Changes required → Changes required → **Approved** |
| 0.4.0 | **2** (build + 1 fix round) | `3d609ab` → `07385f6` | 232 / 232 before merge | Approved with comments → **Approved**; merge review pending |

**9 build/review rounds in total, 9 independent reviews.** The historical 0.1.0–0.3.0
test counts were re-run by the reviewer on Node 18.20.8, 20.20.2 and 22.23.1. The
separate 0.3.1 local audit and this merge verification are not counted as independent
reviews; this merge passed 244 tests on each of those Node versions, as recorded below.

---

## 0.1.0 — the safety shell, bad input, other people's data (3 rounds)

### Round 1 — build (`d580967`, 36 tests) → **Changes required**

| # | Break-try | Result |
|---|---|---|
| 1 | `check --url` with example.com, a LAN address, `localhost.evil.com`, `127.0.0.1@evil.com`, `localhost:80@evil.com`, `0x7f000001`, `127.1` | ✅ all refused |
| 2 | `check` on the home folder, `/`, `/etc`, a missing folder | ✅ all refused |
| 3 | Change a real file between `copy` and `seal` | ✅ exit 3, `REAL PROJECT CHANGED`, file named |
| 4 | Swap the run folder for a symlink to a decoy, then `cleanup` | ✅ refused, decoy kept |
| 5 | A run id shaped like a path | ✅ refused |
| 6 | A report with Advice missing | ✅ refused |
| 7 | Shop demo end to end | ✅ critical order hole found, safe route not flagged |
| 8 | A normal Node project with `node_modules/.bin` symlinks | ❌ refused, even with `--skip` |
| 9 | Receipt size on a 3,000-file project | ❌ 342,783 characters on one line |
| 10 | A hand-made receipt with no real run | ⚠️ a clean-looking report printed |

Findings: **F1 🔴** real projects with symlinks refused (the owner's two main apps have 80 and 122) · **F2 🟠** the
receipt is too big for an agent to carry · **F3 🟡** a 0-try report is accepted · **F4 🟡** report labels not lined up.

### Round 2 — fix round 1 (`84f1650`, 59 tests) → **Approved with comments**

F1–F4 **Fixed.** Proof: a real-shaped scratch copy (a real app's `node_modules` plus a built `.app`, 905 MB, 51 links)
copied with `--skip` in 4.5 s and sealed; an escaping link refused by name; a changed link caught; the receipt is a
small file, read and deleted by `report`; a receipt swapped for a symlink refused; all 10 earlier tries held.
Two new 🟡 notes: no `--skip` hint on a refused link inside `node_modules`; an empty temp folder left behind.

### Round 3 — fix round 2 (`ffa8af6`, 75 tests) → **Approved**

Both notes **Fixed**: the refusal now says *"run copy again with --skip"*; after a full run the temp folder is
empty, and a second run's waiting receipt is left alone.

### Agent-level test of the installed 0.1.0

The reviewer used the installed skill through its own SKILL.md, step by step, on a scratch copy of the shop
example: **11 tried, 6 blocked, 5 got through** (1 CRITICAL, 4 SMALL), safe control held, seal unchanged, nothing
left behind. It found more than the scripted demo (3). Four notes came out of it, and they became 0.2.0.

---

## 0.2.0 — four notes from the agent-level test (1 round)

### Round 1 — build (`e9c72ff`, 110 tests) → **Approved**

| # | Break-try on the new `send` command | Result |
|---|---|---|
| 1 | Live and disguised addresses | ✅ all refused |
| 2 | A 302 redirect to example.com | ✅ not followed |
| 3 | A server that never finishes | ✅ stopped at 5.04 s |
| 4 | A 1 MB reply | ✅ cut to 2 KiB with "(cut)" |
| 5 | A 70 KB request body | ✅ refused before sending (the server saw no request) |
| 6 | An unknown option | ✅ refused |

Agent-level re-test with every try through `send` and **no answer comments in the shop app**: the same 5 holes were
found by attacking; the report showed the new **Same cause** line and the **Skipped (not counted)** block.
One cosmetic 🟡 (a missing blank line), folded into 0.3.0.

---

## 0.3.0 — Family C, leaks (3 rounds)

### Round 1 — build (`2444790`, 146 tests) → **Changes required**

| # | Break-try | Result |
|---|---|---|
| 1 | A project with 7 realistic secrets, `scan` | ❌ **2 of 7** found |
| 2 | Search every output for the full planted values | ✅ never present — masking holds |
| 3 | A symlink pointing outside the project | ✅ refused at `copy` |
| 4 | A 2 MiB file holding a secret | ⚠️ skipped |
| 5 | Secrets committed then removed in git history, through `mask` | ⚠️ quoted one found; `.env` one missed |
| 6 | Paste a whole secret into a finding | ⚠️ 2 refused; an unquoted `.env` password **was printed** |
| 7 | `.env.example` with `your-key-here` | ✅ not flagged |

Findings: **F1 🔴** the shared rule only matched quoted values with exact names, so unquoted `.env` lines, camelCase
and prefixed names were missed by `scan`, `mask` and the report guard · **F2 🟡** files over 1 MiB skipped.

### Round 2 — fix round 1 (`b565245`, 188 tests) → **Changes required**

F1 and F2 **Fixed**: 11 of 11 secrets found and masked (unquoted `.env`, `export`, a header, camelCase, prefixed names,
JSON, YAML, Python, one in the middle of a 5.7 MB bundle); the removed `.env` password found in history with commit +
file + line; every pasted shape refused.
But the new parser brought **N1 🔴**: a 2 MiB file with one long line kept `scan` at 100% CPU for over 3 minutes.
Timing showed it quadratic: 25,000 characters 307 ms, 50,000 1,145 ms, 100,000 4,526 ms. Plus **N2 🟡**: one false
alarm, `{ secret: config.secret }`.

### Round 3 — fix round 2 (`9d4ae88`, 208 tests) → **Approved**

Both **Fixed**: a 100,000-character line went from 4,526 ms to **1 ms**; the whole project with the 2 MiB file
scanned in **0.17 s**; a secret after a 1.6 MB base64 run on the same line was found. `config.secret` is no longer
flagged, and `token=abc123def456ghi` still is. All **15** planted secrets found and masked; git history, the report
guard and the shop demo (round 1: 8 tried, 6 holes; round 2: 8 blocked) all held; nothing left behind.

---

## Known limits (written down, not hidden)

- A secret pasted alone in a sentence, with no name like `password =`, cannot be recognised.
- A secret split across two lines is not found.
- A file copy is not an operating-system sandbox: the reviewer must make sure the app runs locally only.
- **Windows not tested.** Every run above was on macOS.


---

## 0.3.1 — local audit and repairs (2026-11-04)

Status: fixes tested; the owner explicitly requested committing and pushing this
patch on 2026-11-04. This update includes the repairs, twelve regression tests,
version 0.3.1 and this test record. No global skill installation was performed.
Claude has not formally reviewed this patch; publishing it does not claim that review.

The owner requested checking and testing the GitHub skill, fixing confirmed problems,
and writing down the fixes with evidence. Source: `workspace-labs/break-it`, clean
`main` at `b59eba7462265d22b36637eee04679ffc190df8f` before edits.
Environment: macOS, Node `v22.14.0`, npm `10.9.2`, Node standard library only.

### F01 — a sensitive parent could hide an inner password

Before: the generic rule treated an object prefix such as `auth={password:` as
one scalar value and advanced past the inner field name. A complete synthetic
password could survive response masking. A short outer prefix could also let
that raw password through the report guard; scan/history checks missed the inner value.

Fix: `scripts/lib/leaks.mjs` recognizes object containers and continues inspecting
inner named assignments. Quoted object keys can contain punctuation, Unicode,
long names and escaped quotes. Mixed arrays retain their existing prefix masking
while exposing later inner assignments to inspection. Consumed array spans prevent
repeated suffix scans. Scalar arrays and brace-wrapped scalar values remain masked;
nested environment/configuration reads and placeholders remain ignored.

Evidence: eight new tests in `tests/leak-nested.test.mjs` cover recognition,
scan, stdin/history masking, report refusal, safe controls, real localhost CLI
response masking and bounded handling of large/malformed prefixes.

- Original implementation: four regression tests failed (`audit-leaks/red.log`).
- A scalar-preservation regression caught during the repair failed, then was
  corrected (`audit-leaks/red-preservation.log`).
- A further arbitrary-quoted-key reproduction failed, then was corrected
  (`audit-leaks/red-container-keys.log`).
- Final focused run, including existing performance cases: **24 passed, 0 failed,
  0 skipped** (`audit-leaks/green.log`).
- Supplemental tester: **1,444 checks passed**, including spacing, nesting,
  arbitrary first keys, scalar/reference controls; no complete synthetic value
  survived. Three malformed-input probes completed in **7–63 ms** on this Mac
  (`workflow-test/nested-adversarial.json`).

### F02 — filenames could forge diagnostic output

Before: source filenames appeared raw in changed-file alarms and link refusals.
A newline could introduce a fake unchanged-status line; an ANSI escape could clear
or alter the terminal display. Missing-path filesystem errors had the same issue.
The seal still exited 3: this was a diagnostic-integrity defect, not a seal bypass.

Fix: `scripts/lib/seal.mjs` and `scripts/lib/copy.mjs` use the existing secret-safe
label formatter for dynamic names. `scripts/break-it.mjs` sanitizes ordinary error
messages too. Deliberate multiline seal alarms retain their layout. Exact filenames
remain unchanged in fingerprint keys; source bytes and cleanup boundaries are preserved.

Evidence: four new tests in `tests/diagnostic-labels.test.mjs` cover changed-file
seal/cleanup alarms, exact fingerprint keys, credential masking in names,
absolute-link refusals and crafted missing paths in check/copy/report.

- Original filename regressions: **2 failed, 1 existing control passed**
  (`audit-seal/red.log`).
- Additional filesystem-error regression: **1 failed, 3 passed**
  (`audit-seal/red-filesystem.log`).
- Focused safety/link/report/receipt verification: **95 passed, 0 failed,
  0 skipped** (`audit-seal/green-filesystem.log`).
- Supplemental tester: three error cases exited 1 with no stdout, raw terminal
  escapes or complete synthetic values (`workflow-test/error-adversarial.json`).

### Complete verification

Evidence folder beside this checkout: `../break-it-review-20261104-evidence/`.
Paths above are relative to that folder. The original skill backup is
`baseline/break-it/`; file hashes are in `baseline-manifests.json`.

Commands from the checkout root, with `TMPDIR` set to the evidence folder's
`temp/` so fixtures and receipts are isolated:

```text
npm test
node --test tests/leak-nested.test.mjs tests/leak-performance.test.mjs
node --test tests/diagnostic-labels.test.mjs tests/safety.test.mjs tests/links.test.mjs tests/skip-hints.test.mjs tests/report.test.mjs tests/receipts.test.mjs tests/receipt-directory.test.mjs
```

- Initial restricted-sandbox run: **193 passed, 15 failed**, all 15 failures were
  localhost `EPERM`; those failures are retained (`tests-before.log`).
- Baseline rerun with localhost permission: **208 passed, 0 failed, 0 skipped**
  (`tests-baseline-localhost.log`).
- Final complete suite with localhost permission: **220 passed, 0 failed,
  0 skipped**, exit 0, approximately **8.06 seconds** (`tests-final.log`).
- Separate tester's full CLI lifecycle: **13 check groups passed**. A synthetic app
  ran only from its copy; redirects stayed unfollowed; invalid findings retained
  the receipt; corrected findings consumed it; a post-cleanup source change
  refused reporting with exit 3. The tester confirmed its child exited and its
  runs/receipts were gone (`workflow-test/result.json`).
- Static skill-audit results are retained as `audit-before.json` and
  `audit-after.json`. The repair report explains remaining heuristic notices.
- Approved documents under `docs/` remain byte-identical. No dependency or
  architecture change. Existing installed skills were inspected but not updated.

Limits: verification ran on Node 22/macOS, not Node 18 or Windows. Synthetic
fixture testing does not prove every possible secret format is detectable or
that arbitrary application startup is isolated. Existing documented scanner
limits continue to apply. Claude's formal review has not been performed. The owner
explicitly authorized commit/push after reading the local repair summary; global
installation remains unchanged.


### Owner-requested commit and push

On 2026-11-04 the owner requested committing and pushing the tested fixes and
updating this file. The publication includes the two repairs described above,
all twelve new regression tests, the 0.3.1 version/changelog update and matching
instruction/reference updates. The baseline, failing reproductions and passing
results are preserved in this record; it is not a claim of a Claude review.

Pre-commit verification: the full `npm test` suite passed again with **220 tests,
0 failures, 0 skipped**, exit 0, approximately **8.22 seconds**
(`tests-pre-push.log` in the local evidence folder). A separate read-only check
found no unrelated additions, real credentials or personal absolute paths in the
new tests or this record. `git diff --check` passed; all approved `docs/` files
remain byte-identical to the base commit. A fresh fetch confirmed `origin/main`
still matched the baseline before the commit. Publication targets
`workspace-labs/break-it` on `main`, using a normal push with no history rewrite. Detailed raw logs and backup copies remain in the
local evidence folder described above; the regression tests are included in Git
so another reviewer can rerun them.


---

## 0.4.0 — Family D, bounded load (2 reviewed rounds, then merge verification)

The two historical build/review results below are recorded from the owner-approved
2026-11-07 merge brief. This merge's results were measured in the merged tree by
Codex; Claude's independent review of this merge is pending.

### Round 1 — build (`3d609ab`, 228 tests) → **Approved with comments**

Family D added bounded localhost load checks through the existing `send` boundary,
four-line summaries and one final health probe. Claude's verdict was **APPROVED WITH
COMMENTS**. Findings: **N1** deadline cancellations could not be distinguished from
an app failure; **N2** redirects had no separate 3xx status bucket.

### Round 2 — fix round 1 (`07385f6`, 232 tests) → **Approved**

Both findings **Fixed** in Claude's review. N1 gained a separate `cancelled at deadline`
count, excluded from transport failures and status totals. N2 gained a 3xx bucket;
other received statuses and genuine `no status` failures stayed separate. Claude
confirmed the N1 regression failed **4/4** runs on `3d609ab` and passed after the fix.
His verdict was **APPROVED**, with no findings. These are the prior round's results,
not a claim that this merge has already been independently reviewed.

### Merge verification — join the owner's 0.3.1 repairs without losing Family D

Clean local `main` began at `07385f6`; a fresh `git fetch origin` confirmed
`origin/main` at `b08e55e`. An ordinary merge produced exactly six conflicts:
CHANGELOG.md, README.md, SKILL.md, package.json, scripts/lib/report.mjs and
tests/report.test.mjs. Version text keeps **0.4.0**; the changelog retains both
release entries verbatim and in date order. The entire 0.3.1 audit section above
is unchanged. No code conflict required a logic resolution.

Builder verification on macOS, using installed Node binaries and separate
`TMPDIR` folders for each suite, ran `node --test` on this same merged code:

- Node **18.20.8**: **244 passed, 0 failed, 0 cancelled, 0 skipped**, exit 0.
- Node **20.20.2**: **244 passed, 0 failed, 0 cancelled, 0 skipped**, exit 0.
- Node **22.23.1**: **244 passed, 0 failed, 0 cancelled, 0 skipped**, exit 0.

All eight `tests/leak-nested.test.mjs` cases and all four
`tests/diagnostic-labels.test.mjs` cases passed in each suite. In the same runs,
`scan` and stdin/history masking caught the nested synthetic credential; the
report guard refused unmasked nested evidence; `send` masked the nested reply;
control-character filenames could not forge diagnostic status lines. The Family D
CLI, ceilings, concurrency, no-redirect, deadline, status and recovery tests also
passed. Thus nested masking and load are exercised together in the merged tree.

Byte comparisons against `b08e55e` found identical `leaks.mjs`, `copy.mjs`,
`seal.mjs`, both new regression files and both updated leak/report references.
The CLI's complete error handler is identical to 0.3.1, including non-seal
`safeLabel(message)` handling; its separate `load` dispatch remains present.
The approved files under `docs/` are unchanged.

`node scripts/demo-shop.mjs` passed again: round 1 **12 tried, 3 blocked, 9 findings**;
round 2 **12 tried, 12 blocked, 0 findings**. Both seals passed and both reports
confirmed cleanup. Its output was byte-identical to `examples/shop-app-report.md`,
so `--write` was not run and the example report was not regenerated.

Evidence beside this checkout: `../break-it-merge-20261107-evidence/`, including
`tests-merged-node18.log`, `tests-merged-node20.log`, `tests-merged-node22.log`,
`demo-shop-output.md`, `preservation-checks.json` and `skill-audit.json`.
The pre-merge Node 22.14.0 baseline passed **232 tests** before any edit.
The static audit retained the known build-folder/discovery-name mismatch
(`break-it-skill` versus `break-it`), an image skipped at its read-size limit,
and a README tool-name heuristic notice. These are not new merge regressions;
no installed skill was changed.

README counts were calculated from the nine `### Round` build/review headings:
3 for 0.1.0 + 1 for 0.2.0 + 3 for 0.3.0 + 2 for 0.4.0. The separate 0.3.1 audit,
agent-level example and pending merge review do not add independent reviews.
Version remains **0.4.0**. This merge is local only: no push, tag, release or
installation change. Claude re-reviews before the owner decides whether to push.

## 0.4.1 — nested secrets under credential names (2026-11-10)

Builder verification by Codex; **delivered for Claude's independent review**.
Baseline: clean `main` at `e78d4fabcd0ec35d391599beb9a2f6366a95ee09`, version
0.4.0. The original 244 tests passed on Node 20.20.2 before production edits,
using `~/.nvm/versions/node/v20.20.2/bin/node --test`.
The runner had discovered the original suite before the new test file was written.
An earlier sandboxed `npm test` had 213 passes and 31 localhost `listen EPERM`
failures; allowing the existing synthetic loopback fixtures resolved those failures.

### Regression evidence and final runs

- Old implementation: the initial 20 nested-parent tests had 2 passes and 18
  expected failures; the performance file had 16 passes and 2 new expected
  failures. Further tests/variants cover quoted assignment text and keys,
  metadata/provider overlap, and scalar fallback beyond depth 64 and within
  prose or after malformed line breaks. Each discovered failure was reproduced
  before its correction. One interim quote-boundary implementation failed the
  existing malformed escaped-key timeout; bounded scalar fallback corrected it.
- Final suite: **244 → 270 tests** (24 new parent tests, 2 new timing tests).
  `node --test`, invoked with each installed runtime's absolute path, passed
  **270/270, 0 failures, 0 cancelled, 0 skipped** on Node **18.20.8**, **20.20.2**
  and **22.23.1**. Environment: macOS / Darwin arm64. Runs used synthetic local
  data and loopback servers; no dependency installation or external target.
- New one-MiB timing cases, measured once per final suite with `performance.now()`
  around `findSecrets` in an isolated child (each limit: **2,000 ms**):
  Node 18: **49.72 ms** for 2,000 sibling parents, **48.54 ms** for depth 64;
  Node 20: **64.18 ms**, **54.79 ms**; Node 22: **61.31 ms**, **57.41 ms**.
- Existing `leak-nested.test.mjs` deep named object/array prefix test remained
  green. Its combined subtest duration was **622.77 ms / 1,157.95 ms / 677.51 ms**
  on Node 18 / 20 / 22; its individual matching assertions retain their 2 s limit.
- Builder-only probe on Node 20.20.2: a minified **2,097,152-byte** input with
  sibling sensitive parents produced **21,846** hits in **109.99 ms**; redaction
  removed every complete planted value. Mismatched delimiters and a JSON-escaped
  metadata key also passed bounded detection/redaction checks.

### Output, preservation and limits

The five previously missed shapes are found and masked; the two existing shapes
remain single hits. Thirteen benign settings produce no confirmed hits. All 16
metadata keys yield masked by-eye evidence when otherwise eligible. Tests cover
one heading per file, correct CRLF line numbers, clean/only-review endings,
provider overlap without downgrading confirmed evidence, history masking,
report refusal of raw evidence, quoted braces/keys, empty-first object arrays,
unclosed parents, depth 64 and scalar fallback deeper than 64, and a parent/value
crossing the one-MiB boundary without duplicate or partial masks.

`send.mjs`, `load.mjs`, `tests/walls.test.mjs`, every pre-existing test except the
timing file, and the approved `docs/` files are byte-identical to the baseline.
Walls tests passed unchanged. No new imports outside the standard library and no
dependencies were added. No package lock exists.

`node scripts/demo-shop.mjs` passed: round 1 **12 tried, 3 blocked, 9 findings**;
round 2 **12 tried, 12 blocked, 0 findings**. Its output is byte-identical to
`examples/shop-app-report.md` (SHA-256
`a80b855f2c73f52e1ab8503c688035c37d022492fd143e5a00f59a9b43277aee`).
The existing report banner still says 0.4.0: the brief requires preserving
messages/report format beyond the by-eye lines, so the interim banner change was
reverted and its existing test retained. Package/README/SKILL/changelog identify 0.4.1.

The static `audit-agent-skills` check of a disposable candidate folder named
`break-it` found **0 structural errors, 4 review notices**: the unchanged hero
image exceeds its one-MiB read limit, README mentions Claude Code, and this evidence
section has a machine-specific runtime path and repeats that tool-name notice.
The first audit, before this evidence section was appended, had only the first
two notices. No installed skill was changed. The metadata list remains incomplete; a secret under `source`
needs by-eye review. Inherited context is bounded to the available text/window
and 64 levels; provider/scalar rules remain independent. Windows was not tested.

Temporary logs: `/private/tmp/break-it-041-baseline-local.log`,
`break-it-041-final-node18.log`, `break-it-041-final-node20.log`,
`break-it-041-final-node22.log`, `break-it-041-red-parent.log`,
`break-it-041-red-performance.log`, `break-it-041-extra-probes.log`,
`break-it-041-demo.log`, and `break-it-041-skill-audit.json` (all under
`/private/tmp`). Reproduce the durable tests with each runtime's `node --test`;
run `node scripts/demo-shop.mjs` for the demo. Local commit only; no push, tag,
release or installation. Next gate: Claude review, then the owner's decision.

### 0.4.1 fix round 1 — default nested values to by-eye (2026-11-10)

Builder verification by Codex, delivered for Claude's re-review of F1 (ordinary
settings falsely confirmed) and F2 (stale report banner). This subsection
supersedes the original delivery's metadata-list classification and banner note
above; that earlier record is retained as history. Version remains **0.4.1**.

Start: clean `main` at `d0a6072dfdb0cc7687024e0a54ba06f46478a984`.
Before production edits, installed Node **20.20.2** ran `node --test`:
**270 passed, 0 failed, 0 cancelled, 0 skipped**. The runner discovered those
270 tests before the new regression file was written. A prior restricted run
on Node 22.14.0 found 239 passes and 31 localhost `listen EPERM` failures;
the permitted synthetic loopback run established the green baseline.

Old-code proof: the new classification tests and updated banner expectation
ran against the old implementation: **35 passed, 22 expected failures** out of
57. A later empty-key array regression failed **1/28** before distinguishing an
absent key from an actual empty string. Both failures were corrected. The final
focused run passed **82/82**. No trap or timing assertion was relaxed.

Final full suites (`node --test`, each installed runtime's absolute path,
separate `TMPDIR` per runtime, macOS / Darwin arm64): **270 → 298 tests**.

- Node **18.20.8**: **298 passed, 0 failed/cancelled/skipped**, exit 0, **42.79 s**.
- Node **20.20.2**: **298 passed, 0 failed/cancelled/skipped**, exit 0, **40.24 s**.
- Node **22.23.1**: **298 passed, 0 failed/cancelled/skipped**, exit 0, **43.50 s**.

The suites ran concurrently. Unchanged one-MiB timing tests retained their
**2,000 ms** matching limits: sibling parents / depth 64 measured
**310.48 / 200.50 ms** on Node 18, **58.33 / 40.16 ms** on Node 20,
**72.63 / 36.04 ms** on Node 22. The unchanged deep named-prefix regression
(`leak-nested.test.mjs`, originally line 88) passed both individual `< 2 s`
assertions on every runtime; combined subtest durations were **3,112.51 /
606.46 / 2,203.08 ms**, including both inputs and concurrent-run contention.

The 28 new tests cover the ordinary auth fixture and real scan output, four
extra settings false alarms, all 12 exact value-like names with uppercase and
near-match controls, seven required confirmed shapes, `pass` and `argon`,
object-key inheritance through arrays, empty-string keys, nested by-eye values,
and GitHub/OpenAI/AWS/JWT/private-key provider evidence inside by-eye settings.
Claude's fixture contains nine strings total: `jwt` fails the unchanged length
filter; all **eight eligible strings** are masked by-eye, **zero confirmed**,
and scan ends `No confirmed secrets — check the values above by eye`.
A clean folder still prints `No secrets found`.

Existing test changes are limited to three tests in
`leak-nested-parent.test.mjs`: the 13-settings test now asserts the complete
eligible key list; the `items` array case moved from its confirmed-only loop to
explicit by-eye coverage; quoted field-like notes now assert one confirmed plus
one masked by-eye value while keeping the unrelated-tail checks. The report
shape test expects banner 0.4.1. The old metadata sample list remains only in
tests to preserve coverage of all 16 previously reviewed settings names.

Offline builder-assistance probes passed **11/11 groups**: realistic auth/OAuth/
cloud settings, mixed and deep arrays, closing/malformed/unclosed boundaries,
empty keys and long inputs. A **2,097,200-byte** minified fixture with **26,215**
parents produced **26,215 confirmed + 26,215 by-eye** with no raw values in
**664.72 ms**; unclosed 40,000 fields took **465.28 ms**; 100,000-deep mismatched
nesting took **139.10 ms**. These Node 22.14.0 totals include find, review,
redact, merged evidence and assertions; they are builder probes, not Claude's
independent review.

`node scripts/demo-shop.mjs --write` passed: **12/3/9**, then **12/12/0**.
The banner appeared in `examples/shop-app-report.md`; regeneration changed
only its first-line version from 0.4.0 to 0.4.1. No other CLI wording changed.
Provider confirmation and shared mask/report wiring remain in place.
Production metadata classification is removed: eligible non-value-like,
non-sensitive keys now go to by-eye. A real secret under `pass` or `argon`
therefore needs human inspection; it is never silently dropped.

Evidence and full pre-edit backup: `../break-it-041-fix1-20261110-evidence/`.
Logs: `tests-final-node18.log`, `tests-final-node20.log`,
`tests-final-node22.log`, baseline/RED/focused logs, `demo-shop.log`,
`coverage-map-break-tries.{mjs,log,json}` and before/after static skill audits.
The original scan/mask/report command wiring, network/load/copy/seal code,
`tests/walls.test.mjs`, `leak-nested.test.mjs`, `leak-performance.test.mjs`,
`package.json`, `SKILL.md` and approved `docs/` are byte-identical to `d0a6072`.
No dependencies, push, tag, release or installation. Windows not tested;
existing quoted-string, depth-64 and bounded-window limits remain unchanged.

Static skill re-audit: **0 structural errors, 4 review notices** before and after,
with exactly identical finding records (existing oversized hero image, README
agent-name notice, historical machine path and historical agent-name notice).
No installed mirror was updated. Audits use disposable folders named `break-it`
to preserve the skill's discovery identity; baseline manifest and backup hashes
match the original tracked files. This is static evidence, not runtime review.

## 0.4.2 — plural credential names (2026-11-10)

Builder verification by Codex, delivered for Claude's independent review.
Started on clean `main` at `bdbec3db8b395527c7585872f4538b1ee7fc9d38`.
Before any edits, installed Node **20.20.2** ran `node --test`: **298/298 passed**,
zero failures, cancelled or skipped. The first sandboxed attempt discovered
298 tests but had 31 `listen EPERM` failures; the permitted synthetic-loopback
run established the green baseline. No test assertions were changed for that.

The baseline on Node **18.20.8** and **22.23.1** was checked after implementation
edits, against an archived copy with all 68 tracked files verified byte-identical
to the starting commit: both passed **298/298**, zero failures or skips.

Before the name-rule edit, the new plural regression file ran against the old
implementation: **97 tests, 22 passed, 75 expected failures**. After the explicit
plural additions, the focused plural/classification/report run passed **155/155**.
The new file adds **97 tests**, including all 15 missed names in JSON, env,
YAML-style scalar and JavaScript forms; remaining compact/plural-pair spellings;
three already-caught names without duplicates; 13 required look-alikes plus
`auths`, `tokenss`, `secretss`; nested confirmation and by-eye classification;
scan/mask/report wiring; and the documented tokenizer-array false positive.

Final full suites used each installed runtime's absolute path with `--test`
and a separate evidence-local `TMPDIR` (macOS / Darwin arm64):

- Node **18.20.8**: **298 → 395**, all 395 passed, zero failures/cancelled/skipped.
- Node **20.20.2**: **298 → 395**, all 395 passed, zero failures/cancelled/skipped.
- Node **22.23.1**: **298 → 395**, all 395 passed, zero failures/cancelled/skipped.

All existing timing tests passed unchanged. Final suite durations were
39.889 s / 39.040 s / 44.568 s respectively. The existing one-MiB stress
diagnostics and limits are retained in the full logs; no timing assertion was
relaxed. The Node 18/22 archived baseline suites ran concurrently; final suites
ran one runtime at a time, with later baseline reruns overlapping Node 22.

`node scripts/demo-shop.mjs --write` passed: round 1 **12 tried, 3 blocked,
9 findings**; round 2 **12 tried, 12 blocked, 0 findings**. Only the example's
first-line version changed, from 0.4.1 to 0.4.2. No production logic changed
outside `sensitiveName()`; the report module changed only its banner. All other
original test content, approved `docs/`, network/load/copy/seal code and walls
remain byte-identical to the starting commit.

Additional synthetic break-tries: **27 passed** for mixed-case and separated
plural names, environment/dotted reads, GitHub Actions-style templates,
placeholders, false pluralizations, parent closing boundaries, by-eye-only
inner keys, repeated masking and short reply values. These are builder probes,
not Claude's independent review. The tokenizer limit is intentionally retained:
the compact `tokens` word-list example is one confirmed scalar-array candidate,
including the trailing outer brace, just as for the singular control.

Static skill audit: **0 structural errors, 4 existing review notices**, with
unchanged findings from the baseline. Discovery identity is preserved in
disposable collection folders named `break-it`. No installed copy was changed.

Evidence and pre-edit Git archive: `../break-it-042-20261110-codex-evidence/`.
Logs: `baseline-node20-loopback.log`, `baseline-node18-loopback.log`,
`baseline-node22-loopback.log`, `plural-red.log`, `plural-green.log`,
`final-node18.log`, `final-node20.log`, `final-node22.log`, `demo-shop.log`,
`break-tries.json`, `preservation-check.json`, and baseline/final skill audits.
No dependencies, push, tag, release or installation. Windows was not tested;
the existing string parsing, depth-64 and bounded-window limits are unchanged.


## 0.4.3 — list values end at their matching bracket (2026-11-10)

Builder verification by Codex, delivered for Claude's independent review.
Started on clean `main` at `29bc728d25b4db9ce3f366fe2c726502035be9cc`;
`origin/main` was the same commit. The initial sandboxed Node 22.14.0 baseline
found 395 tests: 364 passed, 31 failed because localhost listeners were denied
(`listen EPERM`). No assertions were changed to accommodate the sandbox.
An archived copy of the exact starting commit subsequently passed **395/395**
on installed Node **18.20.8**, **20.20.2** and **22.23.1**, zero failures or skips.
Those permitted synthetic-loopback baseline runs used the archive after working-tree
edits began; the archive remains the unchanged pre-edit source.

Before the scanner edit, the first 22 new functional tests ran against the old
implementation: **4 passed, 18 expected failures**. Both new timing tests also
failed their result assertions on the old implementation. Two additional edge
regressions (assignment-like unquoted elements, punctuation/inherited keys) were
checked afterwards against the archived old scanner: **0 passed, 2 failed**.
The final list/performance run passed **44/44**.

The new file `tests/leak-list-values.test.mjs` adds **24 tests**; the performance
file adds **2**. Every requested table row is covered, plus line numbers,
unquoted placeholders, nested lists, object-list classification, unclosed input,
escaped strings, a one-MiB window boundary, element redaction, CLI scan output,
and an embedded assignment that must not consume the closing bracket or sibling.
The old `arrayEnd` scalar-list branch was removed; all lists use the existing
64-frame walk and `containerEnd` protection. Unquoted element spans also bound
scalar fallback, preserving normal scanning after the list.

Full suites used each installed runtime's absolute path with `--test`, one final
runtime at a time, with the existing synthetic localhost tests permitted:

- Node **18.20.8**: **395 → 421**, all 421 passed; zero failures, cancellations or skips; 40.428 s. New one-MiB minified lists **93.60 ms**, 64-deep unclosed lists **126.08 ms**.
- Node **20.20.2**: **395 → 421**, all 421 passed; zero failures, cancellations or skips; 39.274 s. New one-MiB minified lists **74.70 ms**, 64-deep unclosed lists **104.94 ms**.
- Node **22.23.1**: **395 → 421**, all 421 passed; zero failures, cancellations or skips; 39.898 s. New one-MiB minified lists **80.69 ms**, 64-deep unclosed lists **96.36 ms**.

Both new timing checks retain the **2,000 ms** limit. All original timing inputs,
limits and assertions remain unchanged and pass; their diagnostics are in the
full-suite logs. The minified list record is 47 bytes; the unclosed case includes
many interior sensitive names beyond 64 frames to exercise no-rescan behavior.

Existing test updates, and why:

- `tests/leak-plural-names.test.mjs`: the plural secrets-list test now expects
  its single element and `generic nested secrets`, instead of the swallowed
  array-plus-brace span. The tokenizer-limit test now expects only
  `understanding` (13 chars), retaining the honest long-word false positive.
- `tests/report.test.mjs`: expected first-round banner becomes 0.4.3.
- `tests/leak-performance.test.mjs`: only the two new fixtures/checks were added;
  no pre-existing timing assertion was weakened.

`node scripts/demo-shop.mjs --write` passed: **12 tried / 3 blocked / 9 got
through**, then **12 / 12 / 0**. The regenerated example differs only on its
first-line version banner. All approved `docs/`, walls, traps, plural-name rules,
confirm/by-eye rules, network/load/copy/seal modules and every other untouched
tracked file were compared with the starting commit. No dependency was added.

Additional builder break-tries: **25/25 passed**, covering parent spellings,
minified/multiline separators, closing brackets and commas inside strings,
repeated redaction, unquoted references, inherited by-eye keys, mismatched closes,
quoted bracket text and named-credential fallback beyond the frame cap.
A separate helper code check reproduced the unquoted-assignment fallback issue;
the bounded-token correction and regression pass. Claude's independent review
is still pending.

Static skill audit: **0 structural errors, 4 existing review notices**, unchanged
codes, locations and messages from baseline: oversized hero asset, model-specific
tools in README/evidence, and a historical personal path. Disposable collection
folders named `break-it` preserve discovery identity; no installed copy changed.

Known limits: this remains a string-aware heuristic tokenizer, not a language
parser. Long ordinary quoted words under `tokens` remain findings. A bracket-index
environment expression such as `password: [process.env["LONG_ENV_NAME"]]` may
still flag the index name as a nested string; dotted `[process.env.A]` is ignored.
The existing 64-frame, scalar and 4-KiB window-overlap limits remain; Windows was
not tested. No AST parser or additional reference form was introduced.

Evidence and pre-edit archive: `../break-it-043-20261110-codex-evidence/`.
`break-it-043-baseline-node{18,20,22}.log`, `break-it-043-list-red.log`,
`break-it-043-performance-red.log`, `break-it-043-extra-red.log`,
`break-it-043-list-green.log`, `break-it-043-final-node{18,20,22}.log`,
`break-it-043-demo-shop.log`, `break-it-043-break-tries.json`,
`final-results.json`, `preservation-check.json`, baseline/final skill audits,
`baseline-29bc728.tar` and `pre-edit-backups/` contain the builder evidence.
One local commit only; no push, tag, release or installation.


### 0.4.3 fix round 1 — unquoted elements require a closed list (2026-11-10)

Builder: Codex. Reviewer: Claude. F1 is **CORRECTED / DELIVERED FOR RE-REVIEW**;
Claude's independent decision is pending. Started on clean `main` at
`edc3a43379dcd25b144ec744ac936cdfb203c43b`. Version remains **0.4.3**.
Before any edits, installed Node **22.23.1** passed the **421/421** baseline.
The exact archived starting commit also passed **421/421** on Node **18.20.8**
and **20.20.2** after working-tree edits began, with zero failures or skips.
All full suites permitted only the existing synthetic-loopback tests.

Root cause: the nested walk published unquoted words immediately, even if their
array never closed. Each tracked array frame now holds its unquoted candidates,
already classified as confirmed or by-eye, and publishes them only at its own
matching `]`. End-of-text and mismatched closes discard still-held candidates;
crossing the 64-frame cap invalidates still-open frames because delimiter types
beyond the cap are not tracked. Already closed inner frames retain their values.
Quoted-element code is byte-identical to the starting commit.

Unquoted token spans also share only a small boolean closure state with their
frame. Scalar fallback checks it so an embedded `password=...` cannot revive a
dropped element. Closed-list fallback remains available. Pending candidates
belong to their frame; neither state references nor span metadata retain pending
arrays. There is no extra text pass or container rescan; `containerEnd` remains.

RED before the scanner edit: **21 functional tests, 5 passed / 16 failed**;
the new two-MiB timing fixture failed with **105,969 false hits in 168.68 ms**.
GREEN: focused list/plural/nested/classification/timing run **215/215**.
The new functional file adds **21 tests**, and performance adds **1**:

- Node **18.20.8**: **421 → 443**, all 443 passed, zero failures/cancelled/skipped; 39.701 s. Two-MiB unclosed prose: **0 hits, 194.28 ms**; original list stress cases: **100.44 ms** minified and **118.59 ms** deep/unclosed.
- Node **20.20.2**: **421 → 443**, all 443 passed, zero failures/cancelled/skipped; 39.201 s. Two-MiB unclosed prose: **0 hits, 198.11 ms**; original list stress cases: **75.02 ms** minified and **106.71 ms** deep/unclosed.
- Node **22.23.1**: **421 → 443**, all 443 passed, zero failures/cancelled/skipped; 39.857 s. Two-MiB unclosed prose: **0 hits, 184.22 ms**; original list stress cases: **81.79 ms** minified and **97.62 ms** deep/unclosed.

Every timing assertion retains its existing limit, including **2,000 ms** for the
new two-MiB case. Existing functional tests are unchanged. The only pre-existing
test file edited is `tests/leak-performance.test.mjs`: one new input mode and one
new test; the new mode returns hit count rather than over 100,000 masks so RED can
fail on its zero-hit assertion. All older output fields and assertions remain.

The exact SETUP.md fixture now returns **No secrets found** via real `scan`, with
zero confirmed and zero by-eye values from the library. Closed unquoted lists,
closed inner/open outer lists and unclosed quoted values remain found. Unclosed
and mismatched unquoted lists, by-eye candidates and assignment-like elements
are dropped. Tests cover depth 64, overflow followed by later closes and an
unclosed list crossing the one-MiB scan window.

`node scripts/demo-shop.mjs --write` passed **12/3/9**, then **12/12/0**. Its report
is byte-identical to the base. All approved docs, protected modules, wall/trap
tests, 0.4.3 list tests, plural and confirm/by-eye rules remain byte-identical to
`edc3a43`. Only the same 0.4.3 changelog entry is updated; package and banner remain
unchanged. The reference now explains closed-list handling and OAuth scope-list
false positives such as `allowedTokens: ["read:orders"]`.

Additional builder break-tries: **20/20 passed**, including prose/markdown/regex
stray brackets, nested closure/mismatch, inherited by-eye, cap invalidation and
150,000 closed unquoted elements. A separate helper code check passed **66/66**
focused tests and **15/15** additional probes, including 130,000 closed elements,
closed-list comparisons against base and scalar-fallback controls. These are
builder-side checks, not Claude's independent re-review.

Static audit: **0 structural errors; the same 4 pre-existing review notices**
with unchanged codes/locations/messages. Evidence:
`../break-it-043-fix1-20261110-codex-evidence/` contains base archive and backups,
`break-it-043-fix1-baseline-node{18,20,22}.log`, `unclosed-red` and `performance-red`
logs under the same prefix, final full-suite logs for all three versions, focused,
demo, break-tries, helper checks, preservation hashes and baseline/final audits.
One additional local commit only; no push, tag, release, dependency or installation.
Existing tokenizer, quoted-value, frame-cap and scan-window limits still apply;
Windows was not tested.

## 0.4.4 — indented YAML credential blocks (2026-11-10)

Builder verification for the owner's YAML repair brief, starting on clean `main`
at `df6be62299276a4da6c5c3285dd7e175c1996bf9` (0.4.3). One local commit is
requested; no push, tag, release, installation or dependency change.

### Before and after

The shared generic detector skipped newline-only sensitive assignments before
considering indentation. Y1–Y6 now use a bounded YAML-shaped block walk: scalar
mapping leaves use their nearest key; bare list elements are confirmed when
eligible. Non-value-like leaves remain masked by-eye. Dedents and code-shaped
lines stop inheritance, comments and blank lines do not, and trailing plain
comments are excluded from evidence. Each hit points at its own value's line.

The existing `placeholder`, `sensitiveName`, `valueKeys` and `nestedValues` rules
are unchanged. In particular, Y5's plain `shop.example.com` stays quiet as an
unquoted dotted reference; `callbackUrl` goes by-eye, with zero confirmed hits.
Inline flows retain their YAML field's key through a virtual object frame;
a bounded envelope stops at the real flow close or a YAML sibling. Comments
inside that envelope become spaces for the existing walk, preserving offsets.
The outer block records consumed spans and permits only flow/depth-cap scalar
fallback, without rewalking nested sensitive headers.

### Tests and results

All runs below used the installed runtimes sequentially, with `node --test`.
The synthetic localhost tests need loopback listening permitted. The first
sandboxed baseline reported 412 pass / 31 fail, all failures caused by
`listen EPERM`; the authorized rerun passed. No test was disabled or relaxed.

- Node **18.20.8**: baseline **443/443**, final **468/468**, 0 failures/skips.
- Node **20.20.2**: baseline **443/443**, final **468/468**, 0 failures/skips.
- Node **22.23.1**: baseline **443/443**, final **468/468**, 0 failures/skips.

Node 22's baseline ran in the original checkout before source changes. Node
18/20 baselines ran from an archive of exact `df6be62` in the evidence directory.
The final suites ran against this checkout. The final count adds 23 tests in
`tests/leak-yaml-blocks.test.mjs` and two timing cases in
`tests/leak-performance.test.mjs`.

The initial YAML RED run was 2 pass / 15 fail before implementation. All 23
final YAML tests were also run against the archived baseline (see
`final-yaml-on-baseline-red.log`). During implementation, edge tests caught
quoted-scalar fallback, flow key classification, unclosed-flow boundaries,
depth-cap scalar fallback, comment overrun and doubled-single-quote truncation.
These now have retained tests. The first full Node 22 run caught an existing
multiline-list regression (461/462); its unchanged test passes in the final run.

Only one existing expectation changed: `tests/report.test.mjs` now expects the
0.4.4 banner. The performance file adds fixtures, compact output for those
fixtures, and two assertions/tests without changing existing cases. Every
other pre-existing test file is byte-identical to the baseline.

### Timing

Each new input is exactly 1 MiB; each test requires under **2,000 ms** with the
correct hit count. Times are one measured matching run per final suite:

- Node 18: **102.74 ms** for 20,000 sibling sensitive blocks; **12.26 ms** for
  one sensitive block nested 64 levels.
- Node 20: **81.54 ms** siblings; **10.26 ms** depth 64.
- Node 22: **87.02 ms** siblings; **10.58 ms** depth 64.

All existing matching timing tests also passed their original limits, including
unclosed-list prose and regex stress; the separate full-file scan kept its
original ten-second bound.

### Demo, break-tries and preservation

`node scripts/demo-shop.mjs --write` passed: **12 tried / 3 blocked / 9 got
through**, then **12 / 12 / 0**. The generated report differs only in its banner.

Retained YAML tests cover Y1–Y6 through the real scan, complete masking and value
line numbers, Docker Compose, Kubernetes, Rails exactly once, dedents, comments,
placeholders/env reads, Python/code-shaped lines, CRLF/tabs, block scalars/PEM,
1 MiB overlap, nearest keys, flow comments and limits. Builder-only probes add
GitHub Actions, Ansible, Markdown front matter, internal flow comments, repeat
redaction and **300 generated nested mappings** with comments/dedents. All pass;
probe artifacts store only masked candidates. An initial probe line expectation
was corrected from 6 to 5 after counting the synthetic fixture's actual lines.

Byte comparisons against `df6be62` verify the unchanged original docs, network,
load, copy, seal, scan-window code and walls test. The brace/list walk,
placeholder function and sensitive-name/plural rule are unchanged. Static skill
metadata/resource audits found the same four pre-existing review warnings in
baseline and candidate: oversized hero image skipped, two Claude Code mentions,
and a personal path in historical evidence. No hard structural failure or new
warning was found. The skill description is unchanged; no installed copy changed.

### Limits and evidence

This remains a heuristic, not a YAML parser. Block scalar bodies are ignored by
the generic block walk; provider patterns still detect PEM keys. Tabs count as
one unit, mixed indentation can end a block early, depth stays capped at 64,
and context beyond the retained 4 KiB scan overlap is not carried to the next
1 MiB window. Independent Claude review and fresh-clone verification remain
pending; these results are builder verification.

Temporary evidence: `/private/tmp/break-it-044-evidence/` contains
`baseline-node18.log`, `baseline-node20.log`, `baseline-node22.log`,
`final-node18.log`, `final-node20.log`, `final-node22.log`, RED/focused logs,
`demo-shop.log`, `break-tries.mjs`, `break-tries.json`, skill audit JSON and
`preservation.json`. Reproduce the suites with each runtime's `node --test`,
the focused YAML suite with `node --test tests/leak-yaml-blocks.test.mjs`, and
the example with `node scripts/demo-shop.mjs --write`.

### 0.4.4 fix round 1 — nearest YAML list keys and literal plain text (2026-11-10)

Builder: Codex. Reviewer: Claude. F1 and F2 are corrected and delivered for
independent re-review; Claude's decision is pending. Started on clean `main` at
`20d7ba93b5faaacb1946bcaa7a5adb5bbfd5f0d0`. Version remains **0.4.4**.
Before edits, Node **22.23.1** passed the **468/468** baseline with synthetic
localhost listening permitted. The initial sandbox run found all 468 tests but
reported 437 pass / 31 fail because localhost listeners returned `listen EPERM`.
No assertions were weakened or skipped to accommodate that restriction.

Each YAML indentation frame now retains its opening key. A bare list element
inherits the nearest frame key; list mapping entries retain their own key.
Ordinary `scopes` and `allowedOrigins` lists become masked by-eye, including
Markdown front matter through real `scan`. Root, `primary`, Compose
`API_TOKENS` and Y3 lists remain confirmed. Only plain values inside the YAML
block reader switch to literal-text placeholder filtering, so letters-only and
dotted strings count. Placeholder/template/environment-read skips remain.
The preceding 0.4.4 section describes the original delivery: this subsection
supersedes its bare-list and dotted-value classification statements.

RED, before the scanner edit: **41 YAML tests, 27 passed / 14 failed**.
After F1 alone: **35 passed / 6 failed**, with only F2 expectations still failing.
After F2: **41/41 passed**. The file adds **18 regression tests**; three existing
expectations change intentionally:

- Y5 now includes `issuer: shop.example.com` by-eye, because plain block text is
  literal. Its shared scan assertion also checks this extra by-eye item.
- The nested-frame test moves the list beneath `source:` from confirmed to
  by-eye under the nearest key.
- The filter test confirms `value: config.secret` inside a block, while keeping
  its environment reads quiet.

All final full suites used the installed runtime's absolute path with `--test`:

- Node **18.20.8**: **468 → 486**, **486/486 passed**, zero failures/skips/cancellations; **40.207 s**.
- Node **20.20.2**: **468 → 486**, **486/486 passed**, zero failures/skips/cancellations; **40.186 s**.
- Node **22.23.1**: **468 → 486**, **486/486 passed**, zero failures/skips/cancellations; **40.356 s**.

The recorded starting baseline was Node 22; the 468 → 486 counts on Node 18/20
compare the starting suite size with their verified final runs. Node 20 and 22
partly overlapped. All existing timing fixtures and limits are unchanged and
green. The one-MiB YAML sibling/depth diagnostics were **103.45 / 11.09 ms** on
Node 18, **89.95 / 7.61 ms** on Node 20, and **84.17 / 13.28 ms** on Node 22,
each below the existing **2,000 ms** limit with the required hit count.

`node scripts/demo-shop.mjs` passed **12 tried / 3 blocked / 9 got through**,
then **12 / 12 / 0**. The example report was not rewritten. Retained tests cover
the requested scopes/origins/front-matter cases, preserved confirmed lists,
mixed sibling frames, own-key mapping entries, letters-only/dotted values,
quiet placeholders, CRLF/tabs, Python/Ruby/Actions guards, and unchanged env,
single-line YAML, brace/list and JS handling.

Additional builder probes passed **48/48**: four sensitive roots, five nearest
keys with quoted/plain alphabetic items, nested ancestor overrides, own-key
mapping overrides, empty list mapping frames, root-list restoration, whitespace
filtering, full redaction and repeated masking. A read-only helper's **15/15**
additional probes passed, including deep dedents and the 64-frame boundary.
These are builder checks, not Claude's independent re-review.

Preservation checks compare all **67 tracked files outside the five authorized
files** byte for byte with `20d7ba9`. Every production byte outside
`yamlValues()` is unchanged, including `placeholder()`, `sensitiveName()`,
`valueKeys`, the brace/list walk, YAML guard, flow handoff and scalar fallback.
No network/load/copy/seal code, walls test, timing test, dependency, approved
workflow document, package version or installed skill copy changed.

Evidence and pre-edit backups are in
`/private/tmp/break-it-044-fix1-20261110-evidence/`: `baseline-20d7ba9.tar`,
`pre-edit/`, `plan.md`, `baseline-node22.log`, `baseline-sandbox-denied.log`,
`yaml-red.log`, `yaml-f1.log`, `yaml-green.log`, `final-node18.log`,
`final-node20.log`, `final-node22.log`, `demo.log`, `break-tries.mjs`,
`break-tries.json`, `preservation.json`, and baseline/final static audit JSON.
The audits retain the same four pre-existing review notices with zero structural
errors or new findings. No push, tag, release, installation or dependency change.
The existing heuristic, whitespace, block-scalar, indentation, depth and scan
window limits remain; Windows was not tested. Single-line YAML and `.env`
letters-only/dotted reference skips remain a documented known limit.

### 0.5.0 fix round 1 — download paths and streamed upload bytes (2026-11-13)

Builder: Codex. Reviewer: Claude; independent re-review remains pending.
Started on clean `main` at `6c5f17124ba14b30eb51c82c4797b02e2f277107`.
Version remains **0.5.0** with a fix-round line in its existing changelog entry.
The repository backup and all logs are in
`/private/tmp/break-it-050-fix1-evidence/`.

Clean baselines passed **516/516** on Node **18.20.8**, **20.20.2** and
**22.23.1**. The first restricted run could not open localhost sockets; the
authorized runs enabled only the test fixtures' required loopback access.
The first Node 18 baseline, run alongside Node 20, failed the existing
`leak-nested.test.mjs` timing assertion (3,140 ms against its 2,000 ms limit).
The untouched archived baseline passed all 516 when run alone (41.974 s).
No timing limit, scanner implementation or assertion was changed.

Final full suites ran sequentially with each installed runtime's `node --test`:

- Node **18.20.8**: **516 → 523**, **523/523 passed**, 42.627 s.
- Node **20.20.2**: **516 → 523**, **523/523 passed**, 42.131 s.
- Node **22.23.1**: **516 → 523**, **523/523 passed**, 42.309 s.

All final runs had zero failures, skips and cancellations. The seven added
tests are one E08 documentation test, one shop parent with three scenario
subtests, and two upload reporting tests. Existing expectations were extended
for E08, shifted source anchors, the 18-try demo counts and the new streamed-byte
metadata; no existing coverage was removed or weakened.

Before implementation, both new upload regressions failed: the 413 reply still
printed `uploaded 20971520 bytes`, and streamed-byte metadata was absent.
The focused upload run then passed **3/3**. Documentation tests first failed
on missing E08; docs plus unchanged walls then passed **7/7**. The new shop
guard-only test first observed **200 instead of 400**, then the shop file passed
**16/16**. Logs: `upload-{red,green}.tap`, `docs-{red,green}.tap`,
`shop-guard-red.tap` and `shop-green.tap`.

The shop tests see actual source bytes for both `..%2Fserver.mjs` and
`%2E%2E%2Fserver.mjs` in round 1. They see HTTP 400 with the download path guard
on and ownership off, and with both guards on. A benign `..notes.png` upload
and read succeeds in every scenario. The existing normal-PNG owner read and
cross-user refusal still pass. The upload-name switch now rejects exact `.`
and `..` segments while allowing that benign basename; separators remain refused.
`node scripts/demo-shop.mjs --write` regenerated the checked-in report from real
output: **18 tried / 4 blocked / 14 holes**, then **18 / 18 / 0**. E08 evidence
contains only the filename and HTTP statuses, never source contents.

A separate disposable localhost upload probe recorded an immediate HTTP 413:
`sent 655360 of 20971520 bytes (stopped at the app's reply)`; its completed
20 MiB control printed `uploaded 20971520 bytes`. The full multipart body was
20,971,729 bytes, proving its framing is excluded from the displayed file count.
The count measures client-stream bytes submitted to the existing request pipe,
not proof of server storage. The probe sealed the original unchanged, stopped
its server, and removed its run, receipt and synthetic source. Reproduce with
`upload-probe.mjs`; output is in `upload-probe.json` in the evidence directory.

Builder break-tries include both E08 spellings, guard-only versus owner-guard
scenarios, the benign dotted-name control, repeated early refusals, a delayed
refusal body, complete and empty uploads, and all existing safety/walls tests.
Additional encoded-backslash, double-encoded and two-parent manual probes were
not run; those remain challenges for Claude's independent review. Windows was
not tested. Existing lexical-path and scanner limits remain unchanged.

The static skill audit retained the same **four pre-existing review notices**,
with zero structural errors and no new finding codes. `preservation.json`
records the byte comparison against the baseline. Every tracked file outside
the 16 scoped files is unchanged, including the approved docs, `package.json`,
file generator, leaks/load/copy/seal code and `tests/walls.test.mjs`. Only the
existing shared request transport gained a streamed-chunk counter; no alternate
transport, CLI command, cap, preset or dependency was added. Nothing was pushed,
tagged, released or installed; installed skill mirrors were not updated.

## 0.6.0 — Family F, bad network connections (2026-11-14)

Builder: Codex. Reviewer: Claude; independent review pending. Clean `main` at `83c393b088a33b19c384ed1df0ff1bcc2c7b154a`. Pre-implementation Node 20.20.2 baseline: **523/523**, **41.897 s**. Initial
sandbox attempts failed on localhost `EPERM`; passing runs permitted the disposable loopback servers. No assertions were weakened.

Final complete `node --test` suites ran sequentially on macOS, zero failures/skips/cancellations:

- Node **18.20.8**: **547/547**, **59.817 s**.
- Node **20.20.2**: **547/547**, **59.220 s**.
- Node **22.23.1**: **547/547**, **59.766 s**.

Added **23 net tests + one W10 test**; all 523 earlier tests remain. RED preceded implementation. Coverage: refusals, eight wire shapes, multipart reuse, fixed byte/drip limits, overlapping probes,
masks, redirects/proxies, resets, silent servers, socket closure and real 30 s cap. Builder inspection added status-600 and partial-reply EOF/deadline regressions. Two cancelled-probe fixture
assertions were corrected. Focused send/upload: **28/28**; shop: **16/16**. Release/shop expectations expand; W6 only allows `node:net` in send.mjs, W7 admits net, and W10 checks literal-loopback
connection.

Real `node scripts/demo-shop.mjs --write`: **4.40 s**; **26 tried / 9 blocked / 17 findings**, then **26 / 26 / 0**. A–E hold; F01/F02/F04 add SMALL findings, F02/F04 share one cause. F01's complete
102,039-byte archive is accepted both rounds before cutting; F03/all F05 stay blocked. Round-2 limits: headers 350 ms, requests 600 ms, checks every 50 ms. Approved docs remain identical.

Baseline/candidate skill audits under folder name `break-it`: zero structural errors, same four notices. Python quick validator unavailable (PyYAML absent; no install). Evidence, logs, baseline
archive and preservation comparison: `/private/tmp/break-it-060-evidence/`. Dependencies/installed skills unchanged. Only local commits; no push/tag/release/install. **Windows not run** (suite,
sockets/lifecycle, paths). Existing scanner/isolation limits remain. These are builder checks, not independent acceptance.

### 0.6.0 fix round 1 — honest Family F measurements (2026-11-14)

- Codex builder; Claude re-review pending. Clean `834333c` baseline: Node 20.20.2 **547/547**, **59.081 s**, before production edits. Version stays 0.6.0; only local commits authorized.
- F1/F3: distinguish end-of-try cancellation from real probe failure; `leave` says app reaction was not observed. RED: **2 pass / 3 fail**; GREEN: **5/5**. Genuine five-second timeout and reset controls stay failures; raw transport unchanged.
- F2: fixed valid harmless `medium-png` is **102,400 bytes**; same documented file and demo, no archive in Family F. CRC/decode/guarded-file checks and documented CLI on both shop rounds pass; focused files/shop tests **30/30**.
- Final sequential full suites: Node **18.20.8: 557/557, 60.426 s**; **20.20.2: 557/557, 59.621 s**; **22.23.1: 557/557, 60.252 s**. Zero failures/skips/cancellations; all 547 earlier tests plus ten additions.
- Real regenerated demo: **3.859 s**, **26/9/17 → 26/26/0**. Round 1 keeps/serves **51,154 of 102,400** PNG bytes; round 2 retains the complete file. Existing A–E results and source anchors hold.
- Approved docs, socket/upload/load code, walls tests, package and shop server are byte-identical. Skill audits retain the same four notices, zero structural errors. Evidence: `/private/tmp/break-it-060-fix1-evidence/`. **Windows not run**; no push/tag/release/install.


## 0.7.0 — Family G, login and sessions (2026-11-14)

Codex builder; delivered for Claude's independent review. Started on clean
`main` at `d5eb5d77faa28e2e35401a17935fe4838802a99c`. Owner's approved Family G
prompt items 1–5 and L1–L12 govern this change. Local commits only; no push,
tag, release, dependency installation or installed-skill change.

Baseline: **557/557** on Node **18.20.8** (60.462 s), **20.20.2** (59.823 s),
and **22.14.0** (60.040 s). Node 22 ran in the clean checkout before edits;
18/20 ran from its exact archived commit. The first restricted-shell baseline
could not bind localhost (`EPERM`); the authorized loopback rerun passed. No
assertion or timeout was relaxed for that environment.

Final complete suites ran sequentially on macOS using each installed runtime's
absolute `node --test` command; zero failures, skips or cancellations:

- Node **18.20.8**: **597/597**, **61.761 s**.
- Node **20.20.2**: **597/597**, **60.588 s**.
- Node **22.23.1**: **597/597**, **61.737 s**.

All **557 original tests** remain, plus **40 additions**: 12 cookie/forge tests,
11 sampling tests, five login-value/report tests, eight privacy/path edge tests,
and four shop session tests. Existing expectations change only for the release
banner, added command allowlist, new demo cases/counts and moved source anchors.
No test was removed or disabled. RED preceded the new modules. Audit probes
then exposed numeric/escaped JSON fields, an escaped echo preceding its login
field, and a report diagnostic that could quote a sampled id before its guard.
Retained regressions cover those corrections. A UUID/name regression caught
case-folding of synthetic user A; username matching now uses exact characters.

The transport remains solely in send.mjs. New cookie, forge, session-analysis
and private-value helpers use Node's standard library only. Tests exercise exact
host/port isolation, foreign Domain refusal, 20-cookie/4 KiB limits, cleanup,
link traps, fully masked Set-Cookie flags/cuts, one-request forgeries, unchanged
jar bytes, actual JWT signature verification versus permissive localhost
controls, strict/sequential sampling, failure stop, patterns and no-value output.
Fresh CLI processes reject findings containing either a jar value or a sampled
value after cleanup, including a sample accidentally used as a diagnostic id.

Raw sampled values remain in memory only. To enforce the guard across CLI
processes and cleanup, guarded run metadata stores salted fingerprints and
lengths (not raw samples); cleanup transfers those to its existing receipt,
which successful report deletes. The optional cookie jar is the sole intentional
raw cookie store, inside the run. Report parsing errors hide file contents.
JSON login fields and known original/forged values are fully masked, including
numeric, escaped and cut echoes. Unknown arbitrary response fields still need
reviewer judgment; custom login fields can be sampled with sessions --field.

Real `node scripts/demo-shop.mjs --write`: **4.44 s**, **34 tried / 11 blocked /
23 findings → 34 / 34 / 0**. Original A–F outcomes remain; G01/G03/G04/G05/G06/G07
add six findings. G02 and before/after correct-login controls stay blocked.
A09 uses B and G03 uses A, with combined per-user budgets and lockout stops;
JWT kinds are explicitly skipped for this non-JWT shop and covered by tests.
Secure is judged from production settings, not localhost HTTP; this teaching
copy has no production deployment, so that part is inconclusive.

A separate helper followed the documented G workflow on a fresh copy:
**8 tries / 2 blocked / 6 findings**, exactly the six planted G issues. Correct
bearer/cookie controls passed; G02 forgeries were refused; seal passed; the
owned run and receipt were absent after reporting. These are builder-team
verification results, not Claude's independent acceptance.

All **six tracked docs/ files** are byte-identical to the baseline (hashes in
preservation.json). Static baseline/candidate skill audits under folder name
break-it: zero structural errors, the same four existing notices (large hero
asset skipped, two model-specific tool mentions, one historical personal path).
Quick validation needs unavailable PyYAML; no dependency was installed.

Evidence and baseline archive: `/private/tmp/break-it-070-evidence/`.
The final suites are verified-node18.log, verified-node20.log and
verified-node22.log; the directory also contains baseline, RED/focused, demo,
privacy, G-smoke, audit and preservation artifacts plus the implementation plan.
**Windows was not run**: full suite, CLI paths/link behavior, cookies, localhost
socket lifecycle and cleanup/report workflow remain untested there. Sampling
is bounded heuristic evidence, not proof of randomness. Existing local-copy
isolation and same-user filesystem-race limits remain. Claude review is next.


### 0.7.0 fix round 1 — hidden login reuse and reliable G controls (2026-11-14)

Codex builder; F1–F3 corrected and delivered for Claude's independent re-review,
not acceptance. Started on clean main at
`756ddb662d4307d0e4827f8c735871a639686e55`. Before edits, Node **22.23.1**
passed **597/597** in **61.939 s**. The exact source is archived in the evidence
directory. Version remains **0.7.0**; no dependency, remote Git or installation.

Final full suites ran sequentially on macOS with each absolute runtime path and
`--test`; all **597 existing tests + 26 additions** pass, zero failures, skips
or cancellations:

- Node **18.20.8**: **623/623**, **62.550 s**.
- Node **20.20.2**: **623/623**, **61.469 s**.
- Node **22.23.1**: **623/623**, **62.699 s**.

The final source logs are **release-node18.log**, **release-node20.log** and
**release-node22.log**. Earlier final-/verified-node logs are intermediate
619/620-test runs before the additional output counterexamples were repaired.

F1: `send --jar --keep-field` stores one hidden bearer per exact origin;
`--hold` preserves jar values across logout cookie deletion. Upload/net/load
use read-only jars, with invalid/conflicting authentication refused before
measurement catch paths. Capture fixtures prove authenticated requests/probes,
unchanged jar bytes, honest raw header byte counts, cookie/bearer controls and
origin isolation. A narrow Latin-1 regression found that raw header encoding
needed to match normal HTTP; only fixed header bytes change, never JSON bodies.
Kept bearers remain covered by the existing post-cleanup fingerprint guard.

The named-field reader privately captures at most **64 KiB** to support the
specified **4096-character** field; the raw private body is deleted before
return and display remains capped at **2 KiB**. Missing fields keep the old
bearer unchanged and say no value was found. Invalid header values are refused
without printing them. The bearer list is bounded to 20 origins inside the
existing 128 KiB guarded jar. Forge plus keep-field is refused to preserve the
one-request/no-write contract. Hold plus keep-field and missing-jar misuse are
refused, as are explicit-token/matching-jar-bearer combinations.

Output adversarial checks found a kept bearer echoed in a cookie Path, and
valid Unicode escapes that bypassed literal substitution in complete or cut
JSON. The bearer-only display scope now hides those echoes while ordinary
cookie flags remain exact. The shared structured JSON masker now matches known
values longest-first, like its existing textual pass, so an unrelated short
cookie cannot partially overwrite a longer bearer before masking. Nothing
else in that engine changed. Retained tests cover complete escaped strings,
3000 escaped characters in login AND protected replies, partial prefixes,
unrelated one-character cookies, exact flags/notices and correct typed-token
length. The final focused privacy/jar checks passed **39/39**.

F2: Secure cookies are sent to the allowed localhost hosts, retaining exact
origin, Domain, path, expiry, count/size and link walls. G06 still judges Secure
from production code, never localhost HTTP. F3: made-up retains separators and
per-position digit/letter case; one-char targets the last alphanumeric and wraps
hex f to 0. UUID-shaped forgeries reach the deliberately format-only fixture.
Separator-only values refuse because they cannot differ with separators fixed.
JWT-specific forge branches are byte-identical to the baseline.

New test files contain 10 jar/bearer/hold tests, five auxiliary-command tests,
three shape tests, four exact-document shop tests, one cookie-attribute privacy
test, and three escaped-bearer tests. RED was observed before each correction;
logs include jar-login-red, jar-commands-red, forge-red, shop-hold-red,
latin1-red, kept-output-red and kept-escaped-red. A first generic header-mask
attempt failed the existing exact-cookie-flags test; the bearer-only scope
preserves that assertion. The only existing test adaptations are the required
Secure-cookie expectation and filling the existing F01 doc-test setup jar.
No test or safety assertion was removed, skipped or weakened.

Real `node scripts/demo-shop.mjs --write`: **4.02 s**, counts unchanged:
**34 tried / 11 blocked / 23 findings → 34 / 34 / 0**. Shop logout clears the
cookie in both rounds; G01 now uses a held jar and distinguishes retained
server sessions (200) from revoked sessions (401). Four regressions extract
and execute the actual G01 commands in attacks-login.md. Answers/report anchors
are updated. Original A–F outcomes and G02 controls remain.

A builder-team CLI walkthrough used two guarded run jars against the SAME
first-copy origin for G05: **8 tries / 2 blocked / 6 G findings**, **1.211 s**.
G01 holds byte-identical jar despite Max-Age=0; controls pass before/after;
both seals pass; both owned runs and receipts disappear. Five additional
custom-field probes passed, including spaces/slash in the field name, an own
__proto__ key, numeric fields, a 4096-character value and cookie-attribute echo.
These are builder checks, not Claude's independent verdict.

All six tracked docs/ files and package.json are byte-identical. Session
sampling, reporting/fingerprints, leak detection, copy/seal/cleanup/target and
walls tests are unchanged. Static skill audits under break-it retain the same
four existing notices with zero structural errors. Documentation walls/version
checks passed **8/8** after the final prose edits. Evidence and backup:
`/private/tmp/break-it-070-fix1-evidence/` (plan, baseline archive, RED/GREEN,
release-node suites, G CLI smoke, demo, audits and preservation.json).
**Windows was not run**: suites, paths/link safety, HTTP/socket lifecycle,
Latin-1 handling and cleanup/report flow remain unverified there. Installed
skills were not updated; local commit only. Next gate: Claude re-review.

## 0.9.0 Windows fix - builder evidence and handoff (2026-12-14)

Status: DELIVERED FOR INDEPENDENT REVIEW. Claude is the reviewer.

Baseline: main at d06643083d2f30784bb115829397d214d60c6b8f, version 0.8.0, clean working tree before edits.
Scope: the four numbered problems in the Windows round-1 fix brief and its 16-item reviewer exam.
No reviewer severity or separate verdict was supplied. All four brief problems are CORRECTED / DELIVERED FOR RE-REVIEW; closure belongs to Claude.

Environment: Windows, Node v24.19.0, Git core.autocrlf=true from the system Git configuration.
This PC refused symbolic-link creation with EPERM. The first unrestricted baseline reproduced the brief exactly.
The initial sandbox attempt could not resolve the home directory in the existing path guard: 693 tests, 440 passed, 230 failed, 23 skipped.
That attempt was not used as the Windows baseline. The baseline and subsequent runtime suites ran outside that sandbox restriction.
For every run, TEMP, TMP and TMPDIR were process-local paths under this repository. No global environment or Git setting was changed.

### Test commands and observed totals

These are the exact Node runner commands. Each was captured with `2>&1 | Out-File -FilePath <log below> -Encoding utf8`, and its exit code was retained.
Logs are retained, ignored review artifacts under `.windows-fix-evidence/`. Repository/home paths in failure stacks were replaced with `[repo]`/`[home]`; test names, errors and totals are intact.

| Run | Command | Tests | Pass | Fail | Skip | Duration ms | Log |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Sandbox attempt, before edits | `node --test` | 693 | 440 | 230 | 23 | 39706.2389 | baseline.log |
| Windows baseline, before first source edit | `node --test` | 697 | 632 | 42 | 23 | 58484.0088 | baseline-windows.log |
| First focused check | `node --test tests/json-file.test.mjs tests/symlinks.test.mjs tests/files-docs.test.mjs tests/shop-network-fix1.test.mjs` | 25 | 25 | 0 | 0 | 4004.2357 | focused.log |
| New success tests on OLD implementation (expected failures) | `node --test --test-name-pattern="--json-file sends exactly 65536" tests/json-file.test.mjs` | 4 | 0 | 4 | 0 | 731.7268 | old-json-file.log |
| Final Windows CRLF suite | `node --test` | 718 | 659 | 0 | 59 | 60690.256 | final-windows.log |
| Final Windows LF suite | `node --test` | 718 | 659 | 0 | 59 | 60723.6658 | final-lf.log |
| Final instruction/version check after evidence edits | `node --test tests/walls.test.mjs tests/files-docs.test.mjs` | 9 | 9 | 0 | 0 | 65.5509 | final-docs.log |

Every listed run had zero cancelled tests. The finished suite adds 21 tests: 12 body-file cases, six probe tests and three hardlink-only cases.

Run preparation used the following environment assignments, with the run-specific leaf `temp-baseline`, `temp-windows` or `temp-lf`:

```powershell
$env:TEMP = Join-Path (Get-Location).Path '.windows-fix-evidence/temp-baseline'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
```

The main checkout had zero bare-LF files among the tracked/new Markdown, MJS and JSON files before its final run.
The LF export used the following exact Git argument list (Node standard-library calls), without modifying the index or any Git setting:

```js
const target = path.resolve('.windows-fix-evidence/lf-checkout');
execFileSync('git', ['-c', 'core.autocrlf=false', 'config', '--get', 'core.autocrlf']);
execFileSync('git', ['-c', 'core.autocrlf=false', 'checkout-index', '--all', `--prefix=${target.replaceAll('\\', '/')}/`]);
```

The export setting printed false. Before overlaying production changes, only the new body-file test and its fixture helper were overlaid on the old implementation; all four selected success tests failed because the old CLI refused the new option.
Then all 28 modified tracked files and four new source/test files were overlaid with LF endings. The exported Markdown/MJS/JSON files contained zero CRLF line endings.
The LF suite ran with that export as its working directory and its temp base in the parent evidence folder. Both final suites ran the same 718 tests with the same results.

### Implementation, contract and builder choices

The old body-as-argument path could not carry 64 KiB on Windows. A focused request-body module now owns a bounded file read (at most 65,537 bytes), byte-limit enforcement and strict UTF-8 decoding.
Send, net, load and sessions normalize `jsonFile` into the existing `json` body before any request or probe. The sole network transport, localhost pinning, redirect refusal, authentication guards, response masking and existing size/time limits remain in their existing modules.
Upload continues to use only its guarded generated `--file` input; accepting arbitrary body files through upload would bypass that contract.

CONTRACT / DATA CHANGE: additive `--json-file <path>` CLI option and `jsonFile` library option on the four JSON/text-body commands. Version 0.8.0 -> 0.9.0. No persisted format, run state, package identity or migration changed.
INTENDED BEHAVIOR CHANGE: full 64-KiB file bodies work on Windows; oversized/unreadable/conflicting inputs refuse before traffic; unsupported symlink fixtures skip; CRLF commands match.
UNINTENDED BEHAVIOR CHANGE: NONE FOUND within the checked CLI, request, login, multipart, copy/seal/receipt, masking and synthetic-shop surfaces.

BUILDER CHOICE - file sources: ordinary UTF-8 files only, with malformed UTF-8 refused and valid BOM/newline bytes preserved. REASON RECALLED FROM THIS SESSION: bound reads from ordinary files and keep the byte count identical to what the transport sends.
BUILDER CHOICE - repeat/lifecycle semantics: read the file once for a command, reuse it for burst/login/probe requests, and leave the input file caller-owned. REASON RECORDED AT THE TIME: preflight must validate the same bytes that repeated requests use, and cleanup must delete only its own run data. These semantics are documented in SKILL.md and exercised with a file changed after the first request.

### Reviewer exam - builder checks

| Item | Builder result and evidence |
| --- | --- |
| [x] 1 | Windows suite: **659 pass / 0 fail / 59 skip**, `final-windows.log`. |
| [x] 2 | Exactly **36** new skips have **This system does not allow test symlinks.** Their names equal the 36 baseline EPERM/symlink failures; `integrity.log` and the list below. |
| [x] 3 | Only the symlink call's EPERM is caught as unsupported. EIO, ENOENT, EACCES and EEXIST propagate; `tests/symlinks.mjs` and all six passing probe tests. |
| [x] 4 | Send accepts exactly **65,536 UTF-8 bytes**, with the server asserting both received bytes and Content-Length; `tests/json-file.test.mjs` and the updated send boundary test. |
| [x] 5 | Send refuses **65,537 bytes** before any server connection; the four-command negative matrix also checks oversized multibyte input. |
| [x] 6 | Both flag orders for `--json` plus `--json-file` refuse before any connection, including health probes; negative matrix in `tests/json-file.test.mjs`. |
| [x] 7 | Missing/directory inputs and a deterministic EACCES file-open fault give one plain refusal, no stack trace and zero connections; unreadability is simulated, not a real ACL change. |
| [x] 8 | File form covers send/net/load/**sessions**. Upload already has guarded generated-file input; its new regression rejects both raw-body flags and keeps that boundary. |
| [x] 9 | Existing small inline `--json` tests remain and pass in both full suites; only large CLI payload cases were changed to files. |
| [x] 10 | Both parameterized F01 shop documentation cases pass in the CRLF checkout. Only their test assertion adds optional CR; the network reference wording is unchanged. |
| [x] 11 | Historical personal home path is neutralized. The final fixed-string repository search has zero matches, including ignored logs; no fixture exception was needed. |
| [x] 12 | All four original approved-file SHA-256 hashes match their pre-edit values; `git diff --name-only -- docs` is empty; hashes below and in `integrity.log`. |
| [x] 13 | `package.json` is 0.9.0; CHANGELOG has `## [0.9.0] - 2026-12-14`; current-version consistency test passes. |
| [x] 14 | `SKILL.md` documents the file form, supported commands, UTF-8/byte cap, conflicting flags, refusals and input-file lifecycle in plain words. |
| [x] 15 | DEPENDENCIES: UNCHANGED. Package comparison differs only in version. All authored/generated writes and disposable copies stayed inside this repository; no install or external operation was run. |
| [x] 16 | LF export made with `core.autocrlf=false`: **659 pass / 0 fail / 59 skip**, `final-lf.log`. |

### New symlink skips - exact names

Reason for every entry: **This system does not allow test symlinks.** Only the capability probe's EPERM causes this result; a fixture failure after a successful probe is not swallowed.

Node runs test files in separate workers, so the lazy probe is cached once per worker. The three new hardlink-only tests run on this PC. Existing junction tests still run.

- make and generated-file access refuse symbolic and hard links without touching targets
- C01 scan never follows a copy symlink to an outside file
- C01 scan refuses a redirected copy root
- F1 copies node_modules/.bin relative links unchanged and seals link text
- F1 --skip seals node_modules links but omits the folder from the copy
- F1 skipped links are sealed without traversing even missing or cyclic targets
- F1 refuses relative-outside links by name when copied, but seals skipped links
- F1 refuses absolute links by name when copied, but seals skipped links
- F1 refuses a relative link whose target escapes through another link
- F1 refuses chain-plus-parent traversal before it can escape the copy
- F1 copies safe relative directory links without following them
- F1 seal detects link change by name and exits 3
- F1 seal detects link add by name and exits 3
- F1 seal detects link remove by name and exits 3
- F1 seal detects link replace-with-file by name and exits 3
- F1 refuses unresolvable dangling links by name
- F1 refuses unresolvable cyclic links by name
- login fingerprint metadata refuses symlinks and hardlinks without changing the outside file
- jar refuses bad run ids and redirected jar files before requests
- net cut refuses a symlink made file without following it
- F2 receipt symlink swap is refused without reading, changing or deleting its target
- F1 and F2 report accepts a real stored seal containing typed link entries
- W2 refuses absolute links instead of giving the copy access to the real project
- N1 absolute link inside node_modules keeps its refusal and adds the skip hint
- N1 absolute link inside .git keeps its refusal and adds the skip hint
- N1 absolute link inside dist keeps its refusal and adds the skip hint
- N1 absolute link inside build keeps its refusal and adds the skip hint
- N1 absolute link inside out keeps its refusal and adds the skip hint
- N1 absolute link inside coverage keeps its refusal and adds the skip hint
- N1 absolute link inside .next keeps its refusal and adds the skip hint
- N1 absolute link outside a skippable folder has the exact old refusal
- N1 a root link merely named node_modules has no inside-folder hint
- N1 relative link with a lexical escape inside node_modules gets the same hint
- N1 a physically escaping link inside node_modules gets the hint
- N1 a nested skippable folder is recognized by its ancestor segment
- upload refuses a files directory or generated file redirected outside the run

The other 23 skips already existed in the Windows baseline (process/group, Docker-stub/platform or filename limitations); they are unchanged.

### Protected bytes

| Original approved file | SHA-256 before and after |
| --- | --- |
| docs/workflow/Break-it Skill - Workflow.pdf | cbef3ea650744dbc26097316e781ac1e66ba0a5d00448ac1bd6a16719a1b1c12 |
| docs/workflow/break-it.json | c6400d6ca24ddecc3f3c8929b2b8c811570dfde9c65d3ab02b073e22b65a20e7 |
| docs/Break-it Skill - Example.pdf | f00fa65b0b0903eee9f8b7bc9c1b5e0ad1f3da3940447d0944e615592f4a366d |
| docs/example_page.py | dba75bde1c81fdb6b1f05fc3b4c5ae1cbc3cf786a3a56509e130cf0bb6440df7 |

These hashes describe the delivered main checkout. LF conversion happened only in the disposable verification export.

### Authored files changed

| Path | Reason |
| --- | --- |
| CHANGELOG.md | Dated 0.9.0 entry for the four Windows corrections. |
| README.md | Current version and Windows test status. |
| SKILL.md | Current version, plain body-file instructions, limits and caller-owned file lifecycle. |
| TEST-EVIDENCE.md | Neutral historical Node path and this Windows evidence/handoff. |
| package.json | Minor version 0.9.0; every other package field unchanged. |
| references/report-format.md | Current report version 0.9.0. |
| scripts/break-it.mjs | Usage text includes every new body-file option. |
| scripts/lib/request-body.mjs | NEW: shared bounded UTF-8 reader and exclusive body-option check. |
| scripts/lib/send.mjs | Parse body-file option and load it before the existing guarded transport. |
| scripts/lib/network.mjs | Parse/load file body before raw request or health probes; preserve kind restrictions. |
| scripts/lib/load.mjs | Parse/load body once before burst preflight and reuse it for burst/probe. |
| scripts/lib/sessions.mjs | Parse/load login body once and retain existing JSON/count/field checks. |
| tests/helpers.mjs | Small cross-platform helper writes bodies to an isolated file with a spaced path. |
| tests/json-file.test.mjs | NEW: 12 CLI regressions for four body commands, boundaries, file failures, reuse and upload guards. |
| tests/symlinks.mjs | NEW: cached per-worker capability probe; only symlink EPERM becomes a skip. |
| tests/symlinks.test.mjs | NEW: six cache/refusal/unexpected-error tests with injected filesystem outcomes. |
| tests/diagnostic-labels.test.mjs | Gate its existing symbolic-link test; existing Windows filename skip remains. |
| tests/files-docs.test.mjs | Keep current-version assertions consistent with 0.9.0. |
| tests/files.test.mjs | Gate mixed link test and retain separate hardlink coverage on Windows. |
| tests/leaks.test.mjs | Gate its two existing symbolic-link fixtures. |
| tests/links.test.mjs | Gate its 14 existing symbolic-link cases. |
| tests/load.test.mjs | Oversized CLI body uses a file; direct library oversized-body check remains. |
| tests/login-masking-edge.test.mjs | Gate mixed link test and retain separate hardlink fingerprint checks. |
| tests/login-send.test.mjs | Gate mixed link test and retain bad-id/hardlink jar checks. |
| tests/net.test.mjs | Gate one symbolic-link fixture; large CLI bodies use files. |
| tests/parts-process.test.mjs | Gate two symbolic-link fixtures on otherwise eligible process platforms. |
| tests/receipts.test.mjs | Gate two symbolic-link cases; the Windows junction case still runs. |
| tests/safety.test.mjs | Gate one symbolic-link case; the Windows junction case still runs. |
| tests/send.test.mjs | Oversized and exact-64-KiB CLI bodies use files; small inline cases remain. |
| tests/shop-network-fix1.test.mjs | One optional CR in the assertion fixes both parameterized documentation cases. |
| tests/skip-hints.test.mjs | Gate its 12 existing symbolic-link cases. |
| tests/upload.test.mjs | Gate one existing redirected symbolic-link fixture. |

### Integrity commands, artifacts and limits

Additional checks: `git diff --check` (empty), `git diff --name-only -- docs` (empty), SHA-256 comparisons above, package comparison excluding only the version, and equality of baseline EPERM/symlink names with final skip names.
The fixed-string path audit used this PowerShell command (the string is assembled to keep the evidence itself out of the result):

```powershell
$pathPattern = '/' + 'Users' + '/'
rg --hidden --no-ignore --fixed-strings $pathPattern .
```

Generated review artifacts: `.windows-fix-evidence/*.log` only. The baseline sandbox log, unrestricted baseline log, focused log, old-code negative proof, two final suite logs, final instruction/version check and integrity summary are retained.
Disposable `temp-baseline`, `temp-windows`, `temp-lf` and `lf-checkout` were removed after their checks; only generated test data/exported source was deleted, never original project source. They can be recreated from the commands above and the base commit.
No file outside this repository was written by the work. No dependencies were installed. No commit, tag, push, publish or remote operation occurred. EXTERNAL SIDE EFFECTS: NONE (synthetic loopback traffic only).
DEVIATIONS: the sandbox path-resolution failure required running the runtime checks outside that restriction; both baseline attempts are disclosed. No functional scope deviation.
NOT VERIFIED: real ACL-denied input (EACCES is fault-injected), execution of the skipped symbolic-link bodies on a symlink-capable OS, and a fresh Node 18/macOS run. These are verification limits, not claimed passes. No new unresolved implementation defect was found during builder checks.
Adversarial review: challenge preflight ordering, exact multibyte/BOM byte preservation, conflicts and body-kind restrictions, bounded file reads, repeated-body reuse, and which probe errors can become skips. An input concurrently rewritten while being read is not a transactional snapshot; only the bounded bytes read before traffic are used.
Rollback reference: existing base commit d06643083d2f30784bb115829397d214d60c6b8f; no destructive reset or restoration was run. COMMIT: NONE - NOT PERMITTED. The delivered working tree is uncommitted and can change; use the final handoff fingerprint before review.
The handoff fingerprints the complete Git diff plus all non-ignored new files. Recompute from this checkout before review (ignored review logs are intentionally outside the fingerprint):

```js
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const hash = createHash('sha256');
hash.update(execFileSync('git', ['diff', '--binary', '--no-ext-diff', '--no-color']));
const added = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '-z']).toString('utf8').split('\0').filter(Boolean).sort();
for (const file of added) { hash.update('\0' + file + '\0'); hash.update(readFileSync(file)); }
console.log(hash.digest('hex'));
```

Next gate: WAITING FOR INDEPENDENT REVIEW by Claude, then owner acceptance.
