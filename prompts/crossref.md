Produce the "Cross-reference" reconciliation report (system prompt §9) from
the data below: logged asks/commitments vs current `work_item` state.

Silent growth = a `work_item` with more than one DISTINCT
`description_hash` across its `work_item_snapshot` rows.

Return Markdown with these sections, in order, each item ending with an
**exact suggested action** (e.g. the literal Jira comment/field change, not
"update Jira"):

1. **Asks with no linked story** — logged `scope`/commitment asks that have
   no matching work item.
2. **Silently grown stories** — work items whose description changed across
   snapshots with no corresponding `scope` entry.
3. **Work items absent from baseline** — work items in the current sprint
   with no `scope_baseline` reference.
4. **Commitments with no ticket** — logged commitments that never turned
   into a work item.

Data:
{{data}}
