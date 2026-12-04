# Implementation Plan: readme-docs

## Overview

Docs and config only. Edit LICENSE, fix `.gitignore`, write README, check `.kiro` tracking, then commit and push by explicit path.

## Tasks

- [ ] 1. Update LICENSE copyright holder
  - Replace line 2 with `Copyright (c) 2026 Sriram Bhagavath`; leave all other bytes unchanged.
  - _Requirements: 1.1, 1.2_

- [ ] 2. Rewrite `.gitignore`
  - Write `*.db`, `*.db-journal`, `*.db-wal` once each, UTF-8 without BOM, LF.
  - Verify `git check-ignore -v server/ball-in.db` prints a match.
  - _Requirements: 2.1, 2.2, 2.3_

- [x] 3. Create `README.md`
  - Write the sections listed in requirements 3.2, UTF-8 without BOM.
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

- [ ] 4. Check `.kiro` tracking state
  - Run `git status --short` and `git ls-files .kiro`; report untracked files under `.kiro/specs/` or `.kiro/hooks/`.
  - _Requirements: 4.1_

- [ ] 5. Commit and push
  - Stage by explicit path: `README.md`, `LICENSE`, `.gitignore`, `.kiro/hooks/first-hook.json`, and the untracked files under `.kiro/specs/readme-docs/`.
  - Commit with `docs: add README, confirm LICENSE, final .kiro scaffolding check`, then `git push origin main`.
  - Report `git show --stat HEAD` and the push output.
  - _Requirements: 4.1, 4.2, 4.3_

- [ ] 6. Final report
  - Report the README commit, the LICENSE holder line, `git ls-files .kiro` output and push result.
  - _Requirements: 4.3_

## Notes

- No optional tasks. No code or test files are touched.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3"] },
    { "id": 1, "tasks": ["4"] },
    { "id": 2, "tasks": ["5"] },
    { "id": 3, "tasks": ["6"] }
  ]
}
```
