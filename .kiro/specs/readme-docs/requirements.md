# Requirements Document

## Introduction

Add a root README, set the LICENSE copyright holder, and fix the root `.gitignore` encoding so Git ignores the SQLite database. This is documentation and configuration work only. No code or test files change.

## Glossary

- **Repository**: The Ball-In git repository.
- **README**: The file `README.md` at the Repository root.
- **License_File**: The file `LICENSE` at the Repository root.
- **Ignore_File**: The file `.gitignore` at the Repository root.
- **Demo_Database**: The file `server/ball-in.db`.

## Requirements

### Requirement 1: License holder

**User Story:** As a repository owner, I want the LICENSE to name me as the copyright holder, so that the license attribution is correct.

#### Acceptance Criteria

1. THE License_File SHALL contain the line `Copyright (c) 2026 Sriram Bhagavath` as line 2.
2. THE License_File SHALL keep every other line identical to its prior content.

### Requirement 2: Ignore file

**User Story:** As a developer, I want Git to ignore database files, so that the Demo_Database is never staged.

#### Acceptance Criteria

1. THE Ignore_File SHALL be encoded as UTF-8 without a byte-order mark and use LF line endings.
2. THE Ignore_File SHALL contain exactly the lines `*.db`, `*.db-journal` and `*.db-wal`, each once.
3. WHEN `git check-ignore -v server/ball-in.db` runs, THE Repository SHALL report a matching rule from the Ignore_File.

### Requirement 3: README

**User Story:** As a visitor, I want a README, so that I can understand, run and evaluate the project.

#### Acceptance Criteria

1. THE README SHALL be encoded as UTF-8 without a byte-order mark.
2. THE README SHALL contain, in order, a `# Ball-In` title with a one-paragraph pitch, then the sections `## Live demo`, `## Built with Kiro`, `## Tech stack`, `## Running locally`, `## Running tests` and `## Architecture`.
3. THE README SHALL link the live demo at `https://ballin-production.up.railway.app`.
4. THE README SHALL list each of the ten paths under `.kiro/specs/` once, the steering file `.kiro/steering/business-rules.md`, and the hook `.kiro/hooks/first-hook.json`.
5. THE README SHALL describe the hook as configured to run `npm --prefix server test` on save of a `server/src/**/*.js` file, without claiming it has been observed running.
6. THE README SHALL state that deleting `server/ball-in.db` resets the demo to the seed data.
7. THE README SHALL state that user identity is a demo stub using the `X-User-Id` header.
8. THE README SHALL contain no badges, test counts or features beyond those listed in this document.

### Requirement 4: Safe commit

**User Story:** As a repository owner, I want a safe commit, so that only intended files are published.

#### Acceptance Criteria

1. WHEN files are staged, THE Repository SHALL receive only `README.md`, `LICENSE`, `.gitignore`, `.kiro/hooks/first-hook.json` and the files under `.kiro/specs/readme-docs/`, each by explicit path.
2. THE Repository SHALL leave the Demo_Database unstaged.
3. WHEN the commit succeeds, THE Repository SHALL be pushed to `origin main` with the message `docs: add README, confirm LICENSE, final .kiro scaffolding check`.
