# FarmRoutes Agent Instructions

Before modifying any file inside `farmroutes/` (`app.py`, `algorithms/`, `data/`, `templates/`, `static/`, or `tests/`), **read and follow the workspace skill**:

- [SKILL.md](../.agents/skills/farmroutes-safe-edit/SKILL.md)
- [architecture-contracts.md](../.agents/skills/farmroutes-safe-edit/references/architecture-contracts.md)

After every edit, verify zero regressions by running:

```bash
python ../.agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py
```
