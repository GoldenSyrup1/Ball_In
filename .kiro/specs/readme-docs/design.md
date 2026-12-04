# Design Document

## Overview

Four file-level changes, no code. Detected language: JavaScript (Node.js), but nothing here is compiled or run beyond git commands.

| File | Change |
|---|---|
| `LICENSE` | Replace line 2 only. |
| `.gitignore` | Rewrite as UTF-8, no BOM, LF, three lines. |
| `README.md` | New file with the sections in requirements 3.2. |
| `.kiro/hooks/first-hook.json` | Already exists; staged as is. |

## Implementation notes

- PowerShell `Set-Content` and `>` write UTF-16 or add a BOM. Use the file-writing tool, then check the first bytes (`EF BB BF` and `FF FE` must be absent).
- The LICENSE edit must preserve existing line endings. Use a targeted string replacement of line 2.
- Verification: `git check-ignore -v server/ball-in.db` prints a rule; `git status --short` no longer lists `server/ball-in.db`.
- Staging uses explicit paths only. Never `git add -A`, `.` or `-a`.

## Correctness Properties

Not applicable. This work is documentation and configuration, so no property-based tests apply. Verification uses the example checks above.

## Error Handling

- IF `git check-ignore` prints nothing, THEN re-check the `.gitignore` encoding before continuing.
- IF `server/ball-in.db` appears in `git diff --cached --name-only`, THEN unstage it before committing.
