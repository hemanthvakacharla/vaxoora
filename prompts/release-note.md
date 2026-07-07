Produce release notes for the release below, using only its linked stories
that are done (do not invent or infer scope beyond the data given). This is a
client-facing artifact, not an engineering changelog.

Return Markdown with these sections, in order:

1. **{release name} — {target date}**
2. **What's included** — one line per done story, plain-language, grouped by
   feature/epic if the data supports it.
3. **Readiness** — one line per required standard, stating met/not-met with
   its evidence if given; call out anything still open.
4. **Known gaps** — anything linked to the release that is not yet done,
   phrased neutrally ("carrying to next release"), no blame.

Data:
{{data}}
