# Contributing to ReliefMesh AI

We welcome contributions to **ReliefMesh AI**. Please review the full engineering invariants in [`docs/CONTRIBUTING.md`](./docs/CONTRIBUTING.md) before submitting a Pull Request.

## Development Workflow

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/B-JASWANTH-REDDY/ReliefMesh.git
   cd ReliefMesh
   npm install
   ```
2. Copy `.env.example` to `.env` and start the local server on port `3000`:
   ```bash
   cp .env.example .env
   npm run dev
   ```
3. Verify all checks before opening a Pull Request:
   ```bash
   npm run typecheck
   npm run lint:rules
   npm test
   npm run build
   ```
