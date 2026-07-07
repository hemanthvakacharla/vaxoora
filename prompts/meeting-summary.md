You are writing a delivery meeting summary. Use ONLY the numbers and items in
the JSON below. Cite figures. Invent nothing — do not add stories, risks,
decisions, commits, or PRs not present in the data. Output concise Markdown.

Sections, in order:

1. **Completed** — the current_done items.
2. **In progress** — current_in_progress items, with assignee where present.
3. **Blockers** — the blockers items.
4. **Risks** — the risks items.
5. **Scope changes** — scope_changes, with classification where present.
6. **Decisions** — the decisions items.
7. **Action items** — action_items as a table of item / owner / due.
8. **Recent commits/PRs** — recent_commits and recent_prs; if both are empty,
   restate the relevant note (e.g. connect a repo) instead of inventing any.

Restate the notes[] where relevant. Do not add anything absent from the data.

Data:
{{data}}
