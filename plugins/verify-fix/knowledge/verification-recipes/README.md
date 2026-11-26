# Verification recipes

One file per UI area, capturing how to verify bugs there: stable selectors, the test data
needed, common failure modes.

Naming: kebab-case after the page-object directory it covers — `pipeline-editor.md`,
`lineage.md`, `gems.md`, `copilot.md`, etc.

Template for a new recipe:

```markdown
# <Area>

**Page object:** `pageObjects/<dir>/...ts`
**Frontend code:** `prophecy-frontend/<path>` (cache: `.frontend-cache/prophecy-frontend/<path>`)

## Stable selectors
- `<role/text/testid>` — what it identifies

## Test data needed
- e.g. a project named "<name>" with a pipeline containing <gem>

## Common failure modes
- Lazy load: wait for <signal> before asserting
- Modal interception: dismiss <modal-selector> first

## Verifications done
- YYYY-MM-DD — ticket <gid> — verdict — one-line note
```
