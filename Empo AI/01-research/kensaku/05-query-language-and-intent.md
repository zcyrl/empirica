# Kensaku — query language and intent

**Upstream:** <https://github.com/yjid/kensaku> at `6f964fa` (v1.0.12) `[source]`
**Code:** `src-tauri/src/query/` (`lexer.rs`, `ast.rs`, `parser.rs`, `intent.rs`, `router.rs`, `scope_trie.rs`); docs `docs/USAGE.md`, `docs/ARCHITECTURE.md:278-334`.

`[source]` unless labelled otherwise.

## 1. Lexer

`Token::{Word, Quoted, KeyValue{negated,key,value,quoted_value}, NegatedWord, NegatedQuoted, Regex}` `[source]` `query/lexer.rs:2-14`.

- `re:` special-cased to `Regex` `[source]` `lexer.rs:100-109,115-116`.
- `-` prefix → negated `[source]` `lexer.rs:38-43`.
- `\` escapes only `"` and `\\` `[source]` `lexer.rs:19-21`.

## 2. AST

```rust
Term { text, field: Any|Name|Content|Path, phrase, is_regex }
Filter::{Ext, Type, Modified(RangeOp), Size(RangeOp), Kind(File|Dir), Lang, Name, Path, Not(..)}
RangeOp::{Lt, Lte, Gt, Gte, Between}
Scope { dir_id, include, path }
Mode::{Ranked, Exhaustive}
proximity: Vec<(i, j, distance)>  // near[x]
```

`[source]` `query/ast.rs:12-94`; `NEAR_MAX_DISTANCE = 100` `[source]` `query/parser.rs:558`.

## 3. Grammar (all optional — plain typing always works)

| Key | Effect | Source |
| --- | --- | --- |
| `type:<cat>` | Category filter | `parser.rs:206-219` |
| `ext:<e>` | Strips leading `.`, lowercases | `parser.rs:220-234` |
| `in:<scope>` | Directory trie `resolve()` → `Scope{include:!negated}` else `Filter::Path` fallback | `parser.rs:235-286` |
| `path:<s>` | `Term{field:Path}` | `parser.rs:287-300` |
| `modified:<7d \| >30d \| 7d..30d` | `RangeOp` via `parse_duration_seconds` (`s/m/h/d/w/y`); `<` = `Gte(now-dur)`, `>` = `Lte(now-dur)` (inverted) | `parser.rs:301-327,460-508` |
| `size:>2mb \| <100kb \| 1mb..10mb` | `parse_size` (`b/k/kb/kib/m/mb…`); bare `size:1mb` → `Between(size±1024)` | `parser.rs:328-354,510-553` |
| `is:dir\|file\|image\|video\|audio\|doc\|code\|archive` | Maps to `Kind` or `Type`; else hint + literal | `parser.rs:355-389` |
| `lang:<l>` | `Filter::Lang(lower)` | `parser.rs:390-403` |
| `name:<s>` / `content:<s>` | `Term{field:Name/Content, phrase=quoted}` | `parser.rs:404-419` |
| `mode:exhaustive` | `Mode::Exhaustive`, else `Ranked` | `parser.rs:420-426` |
| `re:<pattern>` | Regex term | `lexer.rs:100-109` |
| `near:5` / `near[5]` | Infix operator, `pending_near` chain, clamped to 100 with hint | `parser.rs:48-58,166-185,560-576` |
| `visual:<text>` | `Filter::Type(image)` + `Term(Any)`; routes to `VisualSearch` | `parser.rs:186-205` |
| leading `src/`, `~/…`, `./…` | First-token dir-like → trie scope | `parser.rs:60-103,456-458` |
| unknown `k:v`, `-word`, `-"p"`, `"phrase"` | Unknown → literal `Term(Any)`; `-word → Not(Path)`, `-"p" → Not(Name)` | `parser.rs:128-145,427-435` |

Quoted strings support spaces; `-` negates; unknown `key:` is treated as literal text; parse errors produce an inline hint, never zero results `[source]` `ARCHITECTURE.md:299-307`, `USAGE.md:44-66`.

Docs reference: `docs/USAGE.md:44-66` (full filter table), `docs/ARCHITECTURE.md:299-307`.

## 4. Deterministic intent compiler (natural language → grammar + chips)

`compile` / `compile_with_aliases` `[source]` `query/intent.rs:55-391`. An explicit `:` token bypasses compilation (grammar wins) `[source]` `intent.rs:64-66`. Otherwise: strip + append, dedupe, remove fillers (`from/the/a/my/show/find…`) `[source]` `intent.rs:371-384`.

| Rule | Emits | Source |
| --- | --- | --- |
| `latest/newest/most recent → newest`, `oldest`, `biggest/largest → largest` | `sort:<order>` chip (`kind=sort`) | `intent.rs:75-97` |
| `today → modified:<1d`, `yesterday → 1d..2d`, `this/last/past week → <7d`, `month → <30d`, `year → <365d` | `kind=time` | `intent.rs:100-134` |
| `last <weekday>` → `modified:Nd..N+1d` (never today); `<N> days ago` (1–365) | `kind=time` | `intent.rs:136-170,444-476` |
| `under/less than/smaller than N kb/mb/gb → size:<N`, `over/more than/… → size:>N`, `huge/big/large → size:>100mb`, `tiny/small → size:<1mb` | `kind=size` | `intent.rs:172-226` |
| `visual search / search visually for / visually` | `type:image`, `kind=visual` | `intent.rs:228-247` |
| `screenshot/image/photo/picture → type:image`, `pdf → ext:pdf`, `video/movie/clip → type:media`, `audio/music/song → type:media`, `code/source → type:code`, `document/doc/spreadsheet/excel/presentation/slide → type:doc`, `folder → type:dir`, `archive/zip → type:archive`, `log → ext:log` | `kind=type` | `intent.rs:249-306` |
| `in <projects\|downloads\|documents\|desktop\|pictures\|videos\|music\|work>` | `in:<place>`, `kind=place` | `intent.rs:309-359` |
| `resume → re:"(?i)(resume\|cv)"` (only inside the place branch — nesting quirk) | `kind=alias` | `intent.rs:312-345,428-434` |

Every inference is returned as a removable chip; the response carries the `interpretation` object; a shared LRU caches `(raw input, config version) → Interpretation`; low confidence asks one chip-based clarification ("@Work or @Personal?"), never a chat paragraph `[source]` `ARCHITECTURE.md:600-640`.

`[inference]` The alias-inside-place nesting means `resume` without a place word does not expand — a minor bug, not a design rule. Flagged here so Empo does not copy the nesting.

## 5. Router (0 ms, no model)

`QueryRoute::{NameCode, ContentPhrase, FilteredScope, SemanticSearch, VisualSearch, ScopeNavigation, General}` `[source]` `query/router.rs:4-12`. Order `[source]` `router.rs:19-73`:

1. Raw ends with `/` or `\` → `ScopeNavigation`.
2. `Filter::Type|Ext` (incl. `Not`) or non-empty scopes → `FilteredScope`; if also `Type(image)`/`Ext(png/jpg/…)` + terms → `VisualSearch`.
3. `phrase || is_regex || field==Content` → `ContentPhrase`.
4. `terms ≤ 2 && no whitespace && is_code_identifier` (`_`/`/``.`/`-` or camelCase) → `NameCode`.
5. `terms ≥ 4 || contains NL stopword` (`how/to/what/is/where/the/…`) → `SemanticSearch`.
6. Else `General`.

Doc table: `ARCHITECTURE.md:309-317`. Scope resolution uses a folded directory-name trie (exact > prefix > fuzzy); ambiguous matches keep the term **and** show a "did you mean 📁 …?" chip; resolved scopes use cached DFS ranges so scoped queries are `O(subtree)`, not `O(corpus)` `[source]` `query/scope_trie.rs`, `ARCHITECTURE.md:318-324`.

## 6. What this means for Empo

- Copy the **bypass rule** (explicit grammar beats inferred intent) and the **chip contract** (every inference visible and removable) — students must see what the AI assumed `[inference]`.
- Copy **negation and silent-literal fallback** (unknown `key:` never zeroes results; errors become hints) — homework queries are messy `[inference]`.
- Do not copy the place-noun list (`projects/downloads/…`); Empo's scopes are `(teacher, course, unit)`, resolved from enrollment, not folder names `[inference]`.
