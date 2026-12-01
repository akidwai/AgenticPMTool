# AgenticPMTool

HealthForceHub PM: a project board for human developers and AI Dev Agents.

## Linking a pull request to a task

Every pull request must be linked to its board task so the **HFH requirements check** can review it against the task's acceptance criteria.

- **Branch name (recommended):** open the task, click **Copy branch name** under *GitHub and completion evidence*, and create your branch with it, for example `hfh/<KEY>-short-title`. `<KEY>` is the 7-character key on the task card.
- **Or the title:** put `[KEY]` in the pull request title, for example `Fix intake typo [6A4HT8N]`.

The check runs on every push. Merging is blocked until it passes and the reviewer approves on the board.
