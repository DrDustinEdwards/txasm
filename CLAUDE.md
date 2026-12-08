# CLAUDE.md - txasm

txasm.org: the meeting platform for the Texas Branch of the American Society for Microbiology. Each meeting is an edition; the same code runs every meeting.

## Rules for this repo

- **Production.** Deploy, release, tag or change a live database only when Dustin tells you to; otherwise a merge deploys. Back up and restore D1 only with d1-dump.

## Commands

- `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`. CI also runs `check:console`, `check:migrations`, `check:session`, `check:dead-methods`, `check:pdfjs` (`npm run sync:pdfjs` after a pdfjs-dist bump) and `build`.
