# DeepTutor — agent loop and capabilities

`[source]` unless labelled otherwise. Pinned commit `f7aed07` (v1.7.1).

## The loop in one paragraph

A chat turn is **one agent loop over one growing conversation**. Each round is
one model call. The model may call tools; each tool result is appended to the
conversation; the next round sees it. A round with **no tool calls** is the
finish: its text is the final answer. All text from earlier rounds is kept and
shown to the reader as commentary, not discarded. This is stated in
`deeptutor/agents/loop/agent_loop.py` (module docstring) and implemented by
`AgenticLoopPipeline` in `deeptutor/agents/loop/pipeline.py`.

This is different from a "plan → tools → separate answer writer" pipeline. The
model writes the answer in the same loop, in the round that stops calling
tools.

## Loop mechanics

| Mechanic | Where | What it does |
| --- | --- | --- |
| Rounds | `agents/loop/agent_loop.py` | Each round is one LLM call; tool calls are dispatched and results appended. |
| Explore budget | `agents/loop/pipeline.py` | Bounds the number of exploration rounds. |
| Settlement phase | `agents/loop/agent_loop.py` | When the budget runs out mid-protocol, a bounded phase lets already-started follow-up finish. A final tool-less round is forced only after that. |
| `ask_user` | `agents/loop/ask_user_drafts.py` | Pauses the turn for a user reply and resumes in-protocol. The card is previewed while the model is still writing it. |
| Context budget | `agents/loop/context_budget.py` | Measures the assembled prompt blocks and tool schemas, so the "window full" readout matches what the provider received. |
| DSML fallback | `agents/loop/dsml_tool_calls.py` | Parses DeepSeek-style text tool calls when the provider does not emit structured tool calls. |
| Native adapter | `agents/loop/native_adapter.py` | A port for a TypeScript chat/partner engine; no model client or loop lives there. |
| Python scheduler | `agents/loop/python_scheduler.py` | Reference scheduler for installs without Node; aligned with the TypeScript engine. |

### The round contract

`deeptutor/agents/chat/prompts/en/agentic_chat.yaml` (labels and loop system
prompt) states the behaviour:

- say what you are about to do and why, in one or two sentences, before a tool;
- after each round, read the result and decide whether more tools are needed;
- when enough evidence is gathered, stop calling tools and write the closing
  answer;
- do not replay the progress notes in the final answer;
- use `read_skill` when a listed skill matches;
- do not invent tool names, parameter names, source IDs, or KB names;
- if a tool fails, diagnose and change strategy; do not resubmit the same call;
- after repeated failures, report honestly instead of claiming success.

### Why the loop matters for Empo

A student question often needs two steps: "find the page" then "explain it
using the page". A loop handles that naturally. A single retrieval-then-answer
chain also works, but the loop can ask a clarifying question, check the
student's attempt, or retrieve a second source without a separate pipeline.

Empo's pilot can use a **bounded loop with three tools**:

1. `search_teacher_resources(query, course_id, filters)`
2. `read_source(source_id, locator)`
3. `ask_student(question, options)` (only when genuinely blocked)

That is enough for grounded Q&A and homework coaching. Add more tools only
when the evaluation shows a concrete gap.

## Capabilities

A capability is a `TurnCapability` with a `CapabilityManifest`:
`deeptutor/core/capability_protocol.py`. It owns the turn and emits stream
events. The manifest declares stages, tools used, CLI aliases, request schema,
and config defaults.

### Built-in capabilities at the pinned commit

| Capability | Module | Stages | What it does |
| --- | --- | --- | --- |
| `chat` | `core` | exploring → responding | The default single agent loop. |
| `ask_questions` | `core` | responding | Chat loop forced through `ask_user`; the model asks the student questions. |
| `deep_solve` | `solve` | responding | Chat loop + solve planning tools; worked reasoning. |
| `deep_question` | `questions` | ideation → generation | Explores/plans, then generates questions one at a time. |
| `deep_research` | `research` | rephrasing → decomposing → researching → reporting | Cited report with a dynamic topic queue and citation manager. |
| `math_animator` | `renderer-manim` | concept analysis → design → code generation → retry → summary → render | Manim animation pipeline. |
| `video_lesson` | `video-lesson` | code generation → render check → render output | Remotion lesson with TTS narration, played in the browser. |
| `visualize` | `visualize` | analyzing → generating → reviewing, or Manim sub-stages | SVG / Chart.js / Mermaid / HTML canvas. |
| `mastery_path` | `mastery` | responding | Mastery tutoring on its own loop; a deterministic engine gates advancement. |
| `immersive_reading` | `reading` | responding | Document- or timestamp-grounded reading loop. |
| `audio_overview` | `audio-overview` | retrieving → script writing → voice generation → publishing | Two-voice audio overview from a KB. |

The list is generated from `deeptutor/modules/manifests/*.json`, not from a
hard-coded Python list. `deeptutor/runtime/bootstrap/builtin_capabilities.py`
builds the specs from the manifests.

### Deep Question

`deeptutor/agents/question/pipeline.py` (docstring):

- **Phase 1 — Explore:** one agentic loop over THINK/TOOL/FINISH, same tools as
  chat. The FINISH text streams as a short preface. Prior quiz history is fed
  in so the model avoids repeats and covers weak spots.
- **Phase 2 — Plan:** one PLAN step emits a JSON plan of per-question
  templates.
- **Phase 3 — Quiz:** for each template, one agentic loop. FINISH is a strict
  JSON payload; the pipeline parses it with a one-shot repair pass and emits a
  `quiz_question_emitted` event so the card renders as soon as it is ready.

This is a good pattern for Empo's future **Practice** mode: plan first, then
generate one question at a time, stream cards, and validate the schema.

### Deep Research

`deeptutor/agents/research/pipeline.py` (docstring):

- **Rephrase:** a mini loop whose only tool is `ask_user`; up to three rounds;
  FINISH text is the refined topic.
- **Decompose:** one OUTLINE step into sub-topics; the capability can return an
  outline preview and resume after the user confirms.
- **Research blocks:** each topic block runs a loop over
  THINK/TOOL/APPEND/FINISH. APPEND mutates the dynamic queue; blocks can be
  processed in series or parallel.
- **Reporting:** OUTLINE → INTRO → SECTION per section → CONCLUSION →
  assemble. Each step emits a trace card and pulls evidence from
  `CitationManager`.

The lesson for Empo is the **outline preview**: do not generate a long,
expensive artifact blindly. Show the plan, let the user confirm, then spend.

### Mastery Path

`deeptutor/capabilities/mastery/capability.py` (docstring):

- There is no bespoke state machine; the agent loop is the tutor.
- The capability marks the turn as mastery mode, resolves the initial path ID,
  owns the path lease, and runs `MasteryLoopPipeline`.
- The loop mounts mastery tools: status, quiz, grade, skip, assess, build,
  paths, switch, leave, revise, profile.
- The pure engine in `deeptutor/learning/` owns the hard per-type mastery gate
  and spaced-repetition arithmetic.
- **Design axiom:** the model decides what to teach and how to question; the
  gate that decides whether the learner may advance is a deterministic engine
  call.

This is directly relevant to Empo's future practice mode. A model should not
decide that a student has mastered a topic. Use a deterministic rule:
correct answers, attempts, and a review schedule.

### Immersive Reading

`deeptutor/capabilities/reading/` and `mode.py`:

- a document, web page, video, or audio source sits beside the thread;
- the loop can list tabs, switch tabs, outline, search, read, view figures,
  navigate the reader, and annotate;
- citations are source-linked and page- or timestamp-based.

Empo's first release can borrow the **source card** and **citation jump**
ideas without building the full reader.

### Visualize and Video Lesson

Both are code-generation pipelines with a review/render loop:

- Visualize emits SVG, Chart.js, Mermaid, or HTML, or routes to Manim.
- Video Lesson writes a Remotion lesson, renders it, checks layout, retries up
  to four times, and narrates with TTS.

These are out of scope for Empo's pilot, but the **render → check → retry**
pattern is useful for any generated artifact.

## Text-to-prompt architecture

The loop's prompt is assembled from blocks, not one string. See
`deeptutor/agents/loop/prompt_blocks.py`:

- foundation blocks: who the assistant is and what a round means;
- runtime blocks: date, memory, learning journal, learner profile, sources,
  notebooks, workspace;
- tool manifest;
- capability playbook.

Runtime blocks are replayed at their original history position, and a new
snapshot is appended only when the rendered value changes. This keeps the
prompt cache stable and avoids repeating the same context every round.

Empo should adopt this idea in a simpler form: **stable prefix + change-only
runtime snapshot + retrieved sources at the end**.

## Loop budgets and failure handling

`[source]` `agents/loop/agent_loop.py`, `agents/loop/pipeline.py`:

- exploration rounds are bounded;
- an empty round (reasoning only, no tool, no answer) gets a nudge;
- a truncated round can continue from where it stopped;
- a repeated reasoning-only round gets a stronger nudge to act;
- a forced finish can happen when the budget is exhausted;
- tool errors are returned to the model; the model is told to change strategy,
  not repeat the call;
- `terminate_turn` on a tool result stops the loop.

For Empo, keep three budgets: **rounds**, **total tokens**, and **wall-clock
time**. The pilot should fail closed and show a clear message, not stream a
half-answer forever.

## What Empo should reuse conceptually

- One loop, tools on demand, a final tool-less round.
- A bounded exploration budget and a settlement phase.
- `ask_student` as a first-class tool, not a separate UI flow.
- Capability manifests and per-capability stages for progress UI.
- A deterministic gate for mastery/practice (not model judgement).
- Outline preview before expensive generation.

## What Empo should avoid

- 11 capabilities at launch.
- The native TypeScript/Python dual scheduler.
- Manim, Remotion, video, audio, and image generation in the pilot.
- Unbounded research loops.
- Model-decided mastery.

## Open questions

- `[unknown]` What is the best round budget for school questions? Measure the
  distribution of tool calls on the golden set.
- `[unknown]` Does `ask_student` improve answer quality enough to justify the
  extra turn? A/B test it.
- `[inference]` A single loop with retrieval + read + ask is enough for the
  pilot; add a planning capability only if the evaluation shows multi-step
  questions failing.
