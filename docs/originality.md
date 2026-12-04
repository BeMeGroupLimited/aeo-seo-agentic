# Originality gate: calibration

Written 2026-12-04. The gate stops a draft that duplicates an existing post: one that answers the same question or serves the same search intent, so the two pages would compete for the same searches. It must not stop topical neighbours (different questions in the same niche), because those build topical authority.

## Why it changed

In the first MVP rehearsal on BeMe, the gate compared whole post texts with bge-small-en-v1.5 cosine and a threshold of 0.88. All three new posts were held as "too similar" to the one live post, "Best AI chatbot for OnlyFans creators", although each answered a different question (0.95, 0.90 and 0.896). In one niche, whole-post similarities sit high.

## Calibration set

187 labelled pairs, built from real data (the raw texts stay out of this public repo):

| Source | Items |
|---|---|
| BeMe MVP posts and drafts (published and held) | 6 |
| Content-quality runs 1 to 3: four questions, each written independently three times, with the pre-revision draft | 23 |
| Demo sample posts (BeMe, plus site B) | 7 |
| Model paraphrases: each BeMe MVP post and sample post re-asked in other words and rewritten from scratch by Sonnet 5.5 | 12 |
| A habit-tracking test fixture (unrelated) | 1 |

| Label | Pairs | What |
|---|---|---|
| duplicate | 35 | 12 independent rewrites of the same question, 11 revisions, 12 paraphrased rewrites |
| neighbour | 119 | every pair of different BeMe questions (one copy per question) |
| borderline | 1 | "How can creators sell content on Telegram with an AI chatbot?" and "What is the best way to sell paid media on Telegram?" (left out of the counts) |
| unrelated | 32 | BeMe posts against the site B post and the habit fixture |

## Results per method (bge-small-en-v1.5)

FA: duplicates accepted. FR: neighbours or unrelated pairs rejected. The threshold shown is the best one for each method on this set.

| Method | Duplicates min / p10 / median | Neighbours median / p90 / max | Unrelated max | Best threshold | FA / FR |
|---|---|---|---|---|---|
| Whole post text (current) | 0.932 / 0.953 / 0.974 | 0.758 / 0.877 / 0.947 | 0.731 | 0.932 | 0 / 1 |
| Intent text (title, answer, headings) | 0.864 / 0.921 / 0.956 | 0.673 / 0.784 / 0.925 | 0.711 | 0.864 | 0 / 2 |
| Question to question | 0.743 / 0.806 / 0.998 | 0.555 / 0.756 / 0.926 | 0.608 | 0.884 | 4 / 1 |
| Answer to answer | 0.825 / 0.856 / 0.937 | 0.691 / 0.791 / 0.890 | 0.695 | 0.825 | 0 / 6 |
| Max of question and answer cosine | 0.897 / 0.918 / 0.998 | 0.694 / 0.815 / 0.926 | 0.695 | 0.897 | 0 / 1 |
| Mean of question and answer cosine | 0.830 / 0.872 / 0.951 | 0.627 / 0.771 / 0.908 | 0.633 | 0.868 | 2 / 1 |
| Word 3-shingle Jaccard | 0.036 / 0.057 / 0.123 | 0.002 / 0.031 / 0.092 | 0.000 | 0.057 | 3 / 1 |
| Max of intent cosine and Jaccard | same as intent cosine | | | | 0 / 2 |
| Whole text, centred on the site's knowledge mean | 0.875 min | 0.902 max | 0.510 | 0.875 | 0 / 1 |
| Whole text at the old 0.88 | | | | 0.88 | 0 / 12 |

No similarity method separates the two classes. The neighbour pair "What is the best AI chatbot for OnlyFans creators?" and "Can OnlyFans creators use an AI chatbot to write their messages?" scores above several true duplicates under every method (0.947 whole, 0.926 question, 0.925 intent). The lowest duplicate is a paraphrase at 0.932. Whole-text cosine has the widest usable gap and is also what linking uses, so it stays as the similarity measure.

## Chosen method: similarity finds candidates, a model decides intent

- **0.97 or more (`originalNearCopy`):** a near copy. It fails with `too_similar` without a model call. All 11 revisions are at 0.987 or more; the highest neighbour is 0.947.
- **0.88 (`originalMaxSimilarity`, unchanged) to 0.97:** a possible duplicate. One model call (agent `originality-checker`) sees the new post's question, title, answer, headings and FAQ questions, and the same for up to 10 closest posts. It reports for each post whether the new post answers the same question or search intent. A duplicate fails with `duplicate_intent`. A post it does not report counts as a duplicate, so the gate fails closed.
- **Below 0.88:** passes. Every duplicate in the set is at 0.932 or more.
- `originalIntentCheck: false` in the profile gives back the plain threshold behaviour.
- On release after an operator edit (deterministic gates only), only near copies fail: the operator's judgment replaces the intent check.

The intent check was measured on all 49 pairs at 0.85 or more (24 rewrites and paraphrases, 24 neighbours, the borderline pair; revisions left out). Its prompt uses examples from an unrelated domain (fitness), not from this set. It labelled **49 of 49 correctly**, including the hard neighbour pair at 0.947. Cost: about $0.003 per pair on Sonnet 5.5. In the gate it is one call per draft, and only when a post scores 0.88 or more.

| On this set | FA (duplicates accepted) | FR (neighbours held) |
|---|---|---|
| Old gate (whole text, 0.88) | 0 / 35 | 12 / 120 |
| Best plain threshold (whole text, 0.932) | 0 / 35 | 1 / 120, with no margin |
| Similarity plus intent check | 0 / 35 | 0 / 120 |

## Linking

Linking still ranks related posts by whole-text cosine. On BeMe it picks sensible neighbours, for example "Best AI chatbot" links from "Can creators use an AI chatbot", "AI clone" and "agency vs AI tool cost". Its `MIN_RELATED` floor of 0.02 was set for Jaccard; with bge every post clears it, which is fine within one niche.
