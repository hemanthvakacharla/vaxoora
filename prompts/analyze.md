Run the §5 automatic analysis on the conversation below. Return ONLY the structured object.

For every item, self-score `confidence` 0–100 per the §3 rubric (source-grounded, cross-checked,
attribution, completeness, consequence). Never inflate — a wrong 98%+ is the worst failure.

Risk uses `green`/`yellow`/`red`. Scope `classification` is `in_baseline`/`gray`/`out`.
`jira_text` and any external draft are ALWAYS-HUMAN — produce the exact text, never mark it as sent.

SOURCE: {{source}}

---
{{text}}
