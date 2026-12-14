# Changelog

## [0.9.0] - 2026-12-14

- Add --json-file to send, net, load and sessions for UTF-8 request bodies up
  to 64 KiB, including on Windows. Refuse mixed body options and unreadable or
  oversized files before any request; keep upload's generated-file guard.
- Probe test symlink support once per worker and skip only when creation is
  refused. Keep other errors failing, tolerate CRLF in the shop command tests
  and remove a personal home-folder path from historical test evidence.

## [0.8.0] - 2026-12-13

- Fix round 2 — mask declared values of eight or more characters even inside
  other text in part logs. Give the app PID and recovery steps when a part's
  supervisor is gone. Allow file-loading words in clear Compose comments.

- Fix round 1 — show skipped scripts and earlier exits, keep short log values
  readable and weak settings hidden, report lost supervisors, block wrapper
  launchers and show each timeout caveat once. Recover from failed starts and
  crashes in the same run, select local Compose services and demonstrate
  parts and leak checks in both shop rounds.

- Add run-owned process and local Compose lifecycle checks, bounded failure
  probes, and masked evidence for browser-exposed credentials and weak settings.
- Review production frontend addresses and origin policy in source. Exercise
  the shop's ordinary routes and dependency failures in separate local fixtures.
- New README hero picture (media/break-it-hero-v2.jpg): your project stays safe under a
  glass dome while only the throwaway copy gets hit.

## [0.7.0] - 2026-11-14

- Fix round 1: retain a hidden JSON bearer per exact origin with --keep-field;
  hold logout reply cookies with --hold; reuse read-only jars through upload,
  net and load. Send Secure cookies to the allowed localhost hosts and preserve
  separators/position classes in made-up and one-char forgeries. The shop now
  clears its logout cookie, and the demo uses the held jar to test revocation.
  Keep version 0.7.0 and the existing isolation, masking and report guards.

- Add Family G login/session checks G01–G07 on the owner's throwaway localhost
  copy only, with made-up users, shape-only evidence and safe controls.
- Add guarded per-run cookie jars, always-masked Set-Cookie headers and four
  single-request login forgeries without changing JWT payloads.
- Add up to 20 sequential login samples with bounded pattern/shape analysis;
  retain only salted fingerprints for post-cleanup report leak rejection.
- Fully mask JSON login fields and known login values in CLI display. Preserve
  existing network ownership, localhost pinning, caps and A–F behavior.
- Extend the synthetic shop and two-round demo with six login/session problems
  and a forged-value refusal control; leave approved documents untouched.

## [0.6.0] - 2026-11-14

- Fix round 1: distinguish a during-probe stopped by the try ending from a real
  failure; use a fixed harmless 100 KiB `medium-png` for cut-upload examples and
  the demo; report `leave` app behavior as not observed. Keep version 0.6.0.
- Add Family F user-side bad-connection checks on the owner's throwaway localhost
  copy: interrupted bodies, slow headers, early departure, incomplete bodies and
  four fixed malformed-request shapes. No outside-service checks are added.
- Add `net` with one raw local connection per command, required same-host/port
  GET probes, fixed shapes, HTTP only and a 30-second cap plus the final probe.
  Keep raw sockets inside send.mjs; only its node:net import widens W6.
- Preserve generated-file validation and reuse upload's multipart builder for
  cut files. Keep bounded masked replies, no DNS/TLS/redirect/retry, no disk
  output and no socket left open. Document our limit as inconclusive on its own.
- Extend the synthetic shop and real two-round demo with interrupted uploads
  and disabled connection limits, plus safe early-departure and broken-request
  controls. Keep existing A–E checks and approved documents unchanged.

## [0.5.0] - 2026-11-13

- Add Family E bad-file upload checks E01–E07 and the valid-image safe control,
  restricted to the owner's throwaway localhost copy with upload storage inside it.
- Add `make` for eight fixed harmless files and `upload` for one streamed
  multipart file per request. Generated files stay in the run; large files,
  compressed zeros, request bytes and deadlines have hard caps. Upload names are
  fixed presets, and local input paths and symbolic-link substitutes are refused.
- Share send's loopback-only transport, no redirects/retries and bounded reply;
  add opt-in bounded response headers so script-serving evidence can be checked.
- Extend the synthetic shop and its scratch repair demo with size, filename,
  inline-script and private-file access cases; regenerate its report from real
  responses. Add regression tests while retaining the existing safety walls.
- Fix round 1: add E08 for reading a known harmless file outside the upload
  folder but inside the copy, give the shop an independent download path guard,
  and report actual streamed file bytes when an upload stops at the app's reply.
  Keep version 0.5.0 and the existing bounds and safety walls.

## [0.4.4] - 2026-11-10

### Fixed

- Read indentation-based YAML values under credential names, including nested
  mappings and bare list items, with the existing length, whitespace,
  placeholder/reference and confirmed/by-eye rules. Values keep their own lines;
  dedented siblings stay outside the credential block.
- Fix round 1: make bare YAML list items inherit their nearest opening key,
  keeping ordinary auth scopes and origins by-eye. Treat plain text inside a
  YAML block as literal so letters-only and dotted credentials are found;
  preserve placeholders and reference skips outside those block scalars.
- Bound YAML inspection to one forward pass per block and at most 64 levels.
  Reject code-shaped lines, ignore comments, and trim trailing plain-value
  comments. Reuse the existing walk for inline flow objects and lists.
- Document block-scalar, tab and scan-window coverage limits. Provider patterns
  still find private-key headers inside block scalars.
- Update versioned documentation, report banner and example for 0.4.4; add YAML
  regression and performance coverage with evidence on Node 18, 20 and 22.

## [0.4.3] - 2026-11-10

### Fixed

- Read every credential list through the existing nested walk, element by element
  through its matching closing bracket, including multi-line and unquoted lists.
  Empty and short-word lists no longer raise false alarms or swallow later fields;
  eligible elements are masked separately and following credentials keep their names.
- Fix round 1: hold unquoted list candidates until their own matching `]`, dropping
  unclosed, mismatched or depth-cap-invalidated frames so stray brackets in notes
  cannot turn later prose into credentials. Keep quoted and completed inner-list
  evidence; document OAuth scope-list false positives.
- Keep the existing filters, confirmed/by-eye classification, plural names and
  bounded container walk. Document the remaining tokenizer limit: ordinary long
  words under `tokens` still qualify, while short words and brackets do not.
- Update the report banner and example report for 0.4.3, with list regression and
  performance evidence.

## [0.4.2] - 2026-11-10

### Fixed

- Recognize explicit plural credential words and compound pairs in the shared
  name rule, so plural scalar fields and nested parents reach the existing
  detection, masking and report guard without a second name list.
- Document and pin the tokenizer `tokens` array false-positive limit while
  preserving scalar-array masking and the nested confirmed/by-eye rules.
- Update the report banner and regenerate the example report for 0.4.2.

## [0.4.1] - 2026-11-10

### Fixed

- Find string values nested beneath credential names, even when their own keys
  are not sensitive. Stop at the parent's matching close brace or bracket,
  respect quoted strings, and bound depth and repeated scanning.
- Separate settings-like inner keys into a masked “Check by eye” list, so a
  possible secret under a metadata key cannot produce a false `No secrets found`.
  Redaction masks those values too; the existing confirmed-hit exit codes stay unchanged.
- Fix round 1: default eligible nested values to masked by-eye evidence. Confirm
  only exact value-like keys, existing sensitive names or bare array elements
  without their own key; arrays beneath object fields keep that field's rule.
  This prevents confirmed false alarms on ordinary auth settings without hiding
  possible secrets under keys such as `pass` or `argon`. Remove metadata-list
  classification while preserving the existing filters, walk and timing limits.
- Correct the report banner to 0.4.1 and regenerate the example report. Document
  the classification limit and add confirm/by-eye regression evidence.

## [0.4.0] - 2026-11-07

- Add Family D, Load: check whether an owner's throwaway localhost copy survives
  many users at once and recovers afterward, with safe controls and report-only advice.
- Add `load` through the existing `send` network boundary: at most 2,000 burst
  requests, 50 in flight, and 30 seconds (also the default hard stop). Cancel
  in-flight burst requests at the deadline, then make one final recovery probe
  with its own five-second deadline. Each burst request retains that deadline too.
- Print only bounded counts, status groups, completed-request latency statistics
  and the recovery result; never print response bodies. Refuse malformed options
  and reuse send's localhost, method, token-header and 64 KiB body validation.
- Extend the synthetic shop and real two-round demo with load failures and an
  unthrottled login, then simulate their fixes only in scratch source. Keep the
  normal catalog route as a safe control in both rounds.
- Preserve the existing copy, seal, cleanup, masking and reporting contracts,
  the one-network-module wall, and the approved documents under docs/ unchanged.
- Fix round 1 (2026-11-07): distinguish the tool's duration cancellations from
  genuine transport failures and send's five-second request timeouts; show
  `cancelled at deadline` separately so our cap cannot look like an app fault.
- Fix round 1 (2026-11-07): give redirects their own 3xx status group, separate
  other received statuses from `no status` failures, and exclude cancellations
  from status totals. Update the four-line summary, guidance and regression
  tests. Version remains 0.4.0; all caps and the send-only boundary are unchanged.

## [0.3.1] - 2026-11-04

- Fix nested object credentials being consumed as outer assignment fragments, so
  scan, history masking, CLI replies and the report guard inspect inner fields.
- Escape control characters and mask candidate secrets in seal/copy diagnostic
  filenames, preventing forged status lines and terminal control sequences.
- Add regression tests and record baseline, failing reproductions, fixed results
  and local workflow evidence in TEST-EVIDENCE.md.

## [0.3.0] - 2026-11-03

- Add TEST-EVIDENCE.md: every round of 0.1.0, 0.2.0 and 0.3.0, with tests, break-tries
  and verdicts.
- Add Family C: secrets in copy-local files and git history, over-sharing replies,
  detailed errors, and passwords/tokens or personal data retained in local logs.
- Add bounded, dependency-free `scan` and stdin `mask` commands with a shared
  documented pattern list, placeholder controls and masked output only.
- Refuse matching unmasked secrets in report evidence and skipped text; separate
  the first same-cause note from findings with a blank line.
- Mask detected CLI reply credentials, including short named values, while
  preserving the response cap; attach historical hunk line numbers to git hits.
- Extend the synthetic shop and real two-round demo with file, reply and error
  leaks, keeping the answer key outside the app and the placeholder unflagged.
- Preserve reviewer-only use, the copy/localhost walls and approved docs unchanged.
- Fix round 1 (2026-11-04): recognize unquoted credentials and sensitive words
  inside prefixed, separated or camelCase names across scan, history masking and
  the report guard; ignore secret-reading expressions and placeholder references.
- Fix round 1 (2026-11-04): scan eligible text files through 20 MiB in 1 MiB
  windows with 4 KiB overlap, deduplicating boundary hits and retaining real line
  numbers; name files above the cap or with an unfinished candidate beyond the
  retained boundary overlap as skipped. Version remains 0.3.0.
- Fix round 2 (2026-11-04): bound generic field names to 128 characters and
  require a name boundary before each candidate, preventing repeated suffix
  matching on long single-line bundles. Avoid rescanning consumed values,
  repeated ignored reads, failed quoted lines and long punctuation tails; keep
  placeholder checks fast and inspect JWT segments without repeated suffix
  retries while preserving supported secret shapes and masking.
- Fix round 2 (2026-11-04): ignore unquoted plain dotted variable references;
  compact object closing braces do not turn those reads into a finding.
  Digit-bearing values and quoted literals retain their existing treatment.
  Version remains 0.3.0.

## [0.2.0] - 2026-11-03

- T1: Add optional skipped-try ids and reasons to findings JSON and reports,
  without changing completed-try counts.
- T2: Connect findings at the same file and line with a same-cause note, ignoring
  anchor text while preserving every finding and count.
- T3: Remove answer comments and try ids from the synthetic shop source; keep
  the answer key outside the app and regenerate the real two-round report.
- T4: Add a one-request localhost-only `send` command with a 5-second deadline,
  no redirects or retries, a 64 KiB body cap and a 2 KiB response display cap.
  Require it for reviewer tries and controls. No new attack family is added.
- Preserve the approved documents under docs/ unchanged.

## [0.1.0] - 2026-11-03

- First reviewer-only release of the four-part safety shell: check a local folder,
  copy it, compare SHA-256 file seals, clean one run and write an evidence report.
- Add bounded bad-user/crash and other-people's-data try lists, a synthetic shop
  with three planted holes, and reproducible before/after reports.
- Keep the owner's approved documents unchanged. No dependencies or installation.
- Add the README hero picture (media/break-it-hero.png); README now says Windows is not
  tested yet.
- Fix round 1: seal symbolic links by their distinct link text and preserve safe
  relative links in copies; skipped folders remain sealed without copying links.
- Keep cleanup receipts in guarded temporary files, read them by run id, and
  delete them after a successful report instead of printing large receipt bodies.
- Refuse zero-try reports and align Tried/Saw/Where/Advice value columns.
- Fix round 2: suggest --skip when an absolute or escaping link is inside a
  skippable folder, while keeping the refusal and containment checks intact.
- Remove the receipts folder non-recursively after its final receipt is deleted;
  leave other runs, nonempty or busy folders, and the temporary base alone.
