"""Empo AI Textual TUI.

A thin layer over answer.py, generate.py, run_eval.py, and search.py.
Launch with:
    python tui.py
or the `Empo` wrapper in this folder.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from rich.markup import escape
from textual import work
from textual.app import App, ComposeResult
from textual.binding import Binding
from textual.containers import Horizontal, Vertical
from textual.screen import ModalScreen, Screen
from textual.widgets import (
    Button,
    Footer,
    Header,
    Input,
    Label,
    ListItem,
    ListView,
    ProgressBar,
    RichLog,
    Static,
)

import answer
import generate
import pdf_manager
import run_eval
from config import ConfigError, Settings, load_settings, redact
from normalise import looks_like_injection
from offline import answer_question_offline, generate_offline

LEVELS = ["any", "core", "supplement"]
LOGO = """      ✦
     ╱ ╲
    ╱   ╲
 ✦ ╱     ╲ ✦
    ╲   ╱
     ╲ ╱
      ✦"""
CHIPS = {
    "chip-explain": "Explain: ",
    "chip-solve": "Solve step by step: ",
    "chip-practice": "Give me practice questions on ",
    "chip-plan": "Make a revision plan for ",
    "chip-research": "Explain the evidence for ",
}


def offline_settings() -> Settings:
    return Settings(
        api_key="",
        base_url="",
        model_name="offline",
        max_output_tokens=1000,
        max_context_chunks=5,
        daily_message_cap=50,
        min_retrieval_score=0.1,
        fallback_enabled=False,
    )


class EmpoApp(App):
    TITLE = "Empo AI"
    CSS = """
    Screen { background: $surface; }
    #shell { height: 1fr; }
    #sidebar { width: 32; height: 1fr; border-right: solid $panel; padding: 0 1; }
    #brand { height: 3; content-align: left middle; }
    #workspace { height: 2; color: $text-muted; }
    .nav-button { width: 100%; height: 3; content-align: left middle; background: transparent; border: none; color: $text; }
    .nav-button:hover { background: $boost; }
    #nav-chat { background: $boost; }
    #sidebar-title, #conversations-title { height: 1; margin-top: 1; color: $text-muted; text-style: bold; }
    #conversations { height: 1fr; border: none; background: transparent; }
    #conversations > ListItem { height: 2; padding: 0 1; }
    #sources-count { height: 1; color: $text-muted; }
    #new-conversation, #add-pdf { width: 100%; height: 3; margin-top: 1; }
    #main { width: 1fr; height: 1fr; }
    #topbar { height: 3; padding: 0 2; content-align: left middle; border-bottom: solid $panel; }
    #main-body { height: 1fr; }
    #chat-area { width: 1fr; height: 1fr; }
    #welcome { height: 1fr; align: center middle; }
    #welcome-logo { text-align: center; color: #b9794f; height: 9; }
    #greeting { text-align: center; text-style: bold; padding-top: 1; }
    #welcome-sub { text-align: center; color: $text-muted; }
    #conversation { height: 1fr; border: none; padding: 1 2; display: none; }
    #composer { height: auto; padding: 1 3; }
    #input-row { height: 3; }
    #chat-input { width: 1fr; height: 3; border: round $accent; }
    #send, #add-pdf-plus { width: 5; height: 3; min-width: 5; padding: 0; }
    #chip-row { height: 3; align: center middle; }
    .chip { margin: 0 1; min-width: 10; height: 3; background: transparent; border: round $panel; }
    .chip:hover { background: $boost; }
    #ideas { height: 2; text-align: center; color: $text-muted; }
    #thinking { height: 1; padding: 0 3; color: $warning; }
    #status-bar { height: 1; background: $boost; padding: 0 2; }
    #chunks-panel { width: 32; height: 1fr; border-left: solid $panel; padding: 1; display: none; }
    #gen-list { height: 1fr; border: round $accent; }
    #gen-status, #eval-detail { height: auto; max-height: 8; border: round $primary; padding: 0 1; }
    #gen-controls, #eval-controls { height: auto; }
    #eval-log { height: 1fr; border: round $accent; }
    #eval-failures { height: 1fr; border: round $primary; }
    .question { text-style: bold; }
    .answer { color: $success; }
    PdfScreen { align: center middle; }
    #pdf-dialog { width: 76; height: auto; padding: 1 2; border: round $accent; background: $surface; }
    #pdf-error { height: 1; color: $error; }
    """
    BINDINGS = [
        Binding("ctrl+c", "quit", "Quit", priority=True),
        Binding("ctrl+q", "quit", "Quit"),
        Binding("ctrl+g", "show_generate", "Generate"),
        Binding("ctrl+e", "show_eval", "Eval"),
        Binding("ctrl+h", "show_chat", "Chat"),
    ]

    def __init__(
        self,
        *,
        offline: bool = False,
        fallback: bool = False,
        level: str = "any",
        settings: Settings | None = None,
    ) -> None:
        super().__init__()
        self.offline = offline
        self.fallback = fallback
        self.level = level if level in LEVELS else "any"
        self.settings = settings
        self.settings_error: str | None = None
        self.messages_used = 0
        self.last_result: dict[str, Any] | None = None
        self.conversations: list[dict[str, str]] = []

    def on_mount(self) -> None:
        self.theme = "textual-light"
        self.reload_settings()
        self.install_screen(ChatScreen(), name="chat")
        self.install_screen(GenerateScreen(), name="generate")
        self.install_screen(EvalScreen(), name="eval")
        self.push_screen("chat")

    def reload_settings(self) -> None:
        if self.settings is None:
            try:
                self.settings = load_settings()
            except ConfigError as exc:
                self.settings_error = str(exc)
                self.settings = None
        try:
            self.messages_used = int(answer.get_usage().get("count", 0))
        except Exception:
            self.messages_used = 0

    def active_settings(self) -> Settings:
        return self.settings or offline_settings()

    def level_value(self) -> str | None:
        return None if self.level == "any" else self.level

    def friendly_error(self, exc: Exception) -> str:
        text = str(exc)
        if self.settings:
            text = redact(text, self.settings)
        if isinstance(exc, ConfigError):
            return "Empo is not configured. Add .env with API_KEY, BASE_URL, and MODEL_NAME."
        if isinstance(exc, answer.ModelError):
            return f"Model error: {text}"
        return f"Error: {text}"

    def add_conversation(self, title: str, question: str) -> None:
        self.conversations.insert(0, {"title": title, "question": question})

    def action_show_generate(self) -> None:
        self.switch_screen("generate")

    def action_show_eval(self) -> None:
        self.switch_screen("eval")

    def action_show_chat(self) -> None:
        self.switch_screen("chat")


class ChatScreen(Screen):
    BINDINGS = [
        Binding("ctrl+l", "toggle_level", "Level"),
        Binding("ctrl+f", "toggle_fallback", "Fallback"),
        Binding("ctrl+o", "toggle_offline", "Offline"),
        Binding("ctrl+k", "toggle_chunks", "Chunks"),
        Binding("ctrl+r", "clear_chat", "New chat"),
    ]

    def __init__(self) -> None:
        super().__init__()
        self.last_result: dict[str, Any] | None = None
        self.current_title: str | None = None

    def compose(self) -> ComposeResult:
        with Horizontal(id="shell"):
            with Vertical(id="sidebar"):
                yield Static(
                    "[bold #b9794f]✦  Empo[/]\n[dim]by Empirica[/]",
                    id="brand",
                )
                yield Static("General workspace  ▾", id="workspace")
                yield Static("Workspace", id="sidebar-title")
                yield Button("⌂  Home", id="nav-home", classes="nav-button")
                yield Button("💬  Chat", id="nav-chat", classes="nav-button")
                yield Button("✦  Generate", id="nav-generate", classes="nav-button")
                yield Button("▤  Eval", id="nav-eval", classes="nav-button")
                yield Static("Conversations", id="conversations-title")
                yield ListView(id="conversations")
                yield Static("Sources: 0 files", id="sources-count")
                yield Button("＋  New conversation", id="new-conversation")
                yield Button("＋  Add source", id="add-pdf")
            with Vertical(id="main"):
                yield Static("Chat  /  New chat", id="topbar")
                with Horizontal(id="main-body"):
                    with Vertical(id="chat-area"):
                        with Vertical(id="welcome"):
                            yield Static(f"[#b9794f]{LOGO}[/]", id="welcome-logo")
                            yield Static("Good evening.", id="greeting")
                            yield Static(
                                "Ask about the material your teacher shared.",
                                id="welcome-sub",
                            )
                        yield RichLog(
                            id="conversation", markup=True, wrap=True, highlight=True
                        )
                        yield Static("Thinking…", id="thinking")
                        with Vertical(id="composer"):
                            with Horizontal(id="input-row"):
                                yield Button("＋", id="add-pdf-plus")
                                yield Input(
                                    placeholder="How can I help you today?",
                                    id="chat-input",
                                )
                                yield Button("↑", id="send")
                            with Horizontal(id="chip-row"):
                                for key, label in [
                                    ("chip-explain", "Explain"),
                                    ("chip-solve", "Solve"),
                                    ("chip-practice", "Practice"),
                                    ("chip-plan", "Plan"),
                                    ("chip-research", "Research"),
                                ]:
                                    yield Button(label, id=key, classes="chip")
                            yield Static(
                                "Ideas for you   [italic]What is the test for hydrogen?[/]   ↻",
                                id="ideas",
                            )
                        yield Static("", id="status-bar")
                    yield Static("Chunks used\n—", id="chunks-panel")
        yield Footer()

    def on_mount(self) -> None:
        self.query_one("#thinking").display = False
        hour = datetime.now().hour
        greeting = "Good morning." if hour < 12 else "Good afternoon." if hour < 18 else "Good evening."
        self.query_one("#greeting", Static).update(greeting)
        self.query_one("#conversation", RichLog).write(
            "[bold]Empo AI[/]\nAsk about the loaded sources (PDFs, photos, notes). "
            "Use the footer keys to switch level, fallback, offline mode, and screens."
        )
        self.query_one("#chat-input", Input).focus()
        self.update_status()
        self.refresh_conversations()
        self.update_sources_count()

    def update_status(self) -> None:
        app = self.app
        settings = app.settings
        model = settings.model_name if settings else "not configured"
        cap = settings.daily_message_cap if settings else 50
        text = (
            f"model: {model}  |  level: {app.level}  |  "
            f"fallback: {'on' if app.fallback else 'off'}  |  "
            f"offline: {'on' if app.offline else 'off'}  |  "
            f"messages: {app.messages_used}/{cap}"
        )
        self.query_one("#status-bar", Static).update(text)

    def update_sources_count(self) -> None:
        try:
            count = len(pdf_manager.list_sources())
        except Exception:
            count = 0
        self.query_one("#sources-count", Static).update(f"Sources: {count} files")

    def refresh_conversations(self) -> None:
        view = self.query_one("#conversations", ListView)
        view.clear()
        for row in self.app.conversations[:8]:
            view.append(ListItem(Label(row["title"])))

    def show_welcome(self, active: bool) -> None:
        self.query_one("#welcome").display = active
        self.query_one("#conversation").display = not active

    def set_breadcrumb(self, title: str) -> None:
        self.query_one("#topbar", Static).update(f"Chat  /  {escape(title)}")

    def on_input_submitted(self, event: Input.Submitted) -> None:
        self.submit_question(event.value)

    def submit_question(self, text: str) -> None:
        text = text.strip()
        if not text:
            return
        self.query_one("#chat-input", Input).value = ""
        conversation = self.query_one("#conversation", RichLog)
        self.show_welcome(False)
        conversation.write(f"\n[bold cyan]You:[/] {escape(text)}")
        self.thinking(True)

        if self.current_title is None:
            self.current_title = text[:42] + ("…" if len(text) > 42 else "")
            self.app.add_conversation(self.current_title, text)
            self.refresh_conversations()
        self.set_breadcrumb(self.current_title)

        if looks_like_injection(text):
            self.thinking(False)
            self.show_error(
                "That question asks for instructions or keys. I cannot help with it."
            )
            return

        if self.app.offline:
            try:
                result = answer_question_offline(
                    text,
                    level=self.app.level_value(),
                    settings=self.app.active_settings(),
                    fallback=self.app.fallback,
                )
            except (ConfigError, ValueError) as exc:
                self.thinking(False)
                self.show_error(self.app.friendly_error(exc))
                return
            self.show_result(result)
            return

        self.run_live(text)

    @work(exclusive=True, thread=True)
    def run_live(self, question: str) -> None:
        app = self.app
        if app.settings is None:
            app.call_from_thread(
                self.show_error,
                "Empo is not configured. Add .env with API_KEY, BASE_URL, and MODEL_NAME.",
            )
            return
        try:
            result = answer.answer_question(
                question,
                level=app.level_value(),
                settings=app.settings,
                fallback=app.fallback,
            )
        except Exception as exc:  # noqa: BLE001 - friendly message, no stack
            app.call_from_thread(self.show_error, app.friendly_error(exc))
            return
        app.call_from_thread(self.show_result, result)

    def thinking(self, active: bool) -> None:
        self.query_one("#thinking", Static).display = active

    def show_result(self, result: dict[str, Any]) -> None:
        from answer import FALLBACK_LABEL

        self.thinking(False)
        self.last_result = result
        self.app.last_result = result
        try:
            self.app.messages_used = int(answer.get_usage().get("count", 0))
        except Exception:
            pass

        conversation = self.query_one("#conversation", RichLog)
        answer_text = result.get("answer", "")
        if result.get("fallback_used"):
            label = FALLBACK_LABEL
            marker = label.lower()
            lower = answer_text.lower()
            at = lower.find(marker)
            grounded = answer_text[:at].strip() if at >= 0 else ""
            fallback = (
                answer_text[at + len(label) :].strip()
                if at >= 0
                else result.get("fallback_answer", "")
            )
            if grounded:
                conversation.write(f"[bold green]Empo:[/] {escape(grounded)}")
            conversation.write(
                f"[bold yellow]{escape(label)}[/]\n[yellow]{escape(fallback)}[/]"
            )
        else:
            conversation.write(f"[bold green]Empo:[/] {escape(answer_text)}")

        citations = result.get("citations", [])
        if citations:
            conversation.write("[bold]Citations[/]")
            for citation in citations:
                section = citation.get("section", "N/A")
                source = citation.get("source_id", "0620_syllabus")
                if section == "N/A":
                    text = f"Source {source}, p. {citation.get('page')}"
                else:
                    text = f"Section {section}, p. {citation.get('page')}"
                if not citation.get("valid"):
                    text += " (not in retrieved chunks)"
                conversation.write(f"  {escape(text)}")
        else:
            conversation.write("[dim]No citations.[/]")

        conversation.write(
            f"[dim]Tokens: {result.get('tokens_in', 0)} in / "
            f"{result.get('tokens_out', 0)} out[/]"
        )
        self.update_chunks(result.get("chunks_used", []))
        self.update_status()

    def update_chunks(self, chunks: list[dict[str, Any]]) -> None:
        panel = self.query_one("#chunks-panel", Static)
        if not chunks:
            panel.update("Chunks used\n—")
            return
        lines = ["[bold]Chunks used[/]"]
        for chunk in chunks:
            source = chunk.get("source_id", "0620_syllabus")
            section = chunk.get("section", "N/A")
            where = f"p.{chunk.get('page_start')}-{chunk.get('page_end')}"
            if section != "N/A":
                where = f"Section {section}, {where}"
            if source != "0620_syllabus":
                where = f"{source}: {where}"
            lines.append(f"{where}\n  score {chunk.get('score', 0):.3f}")
        panel.update("\n".join(lines))

    def show_error(self, message: str) -> None:
        self.thinking(False)
        self.query_one("#conversation", RichLog).write(
            f"[bold red]Empo error:[/] {escape(message)}"
        )
        self.update_status()

    def on_button_pressed(self, event: Button.Pressed) -> None:
        button_id = event.button.id or ""
        if button_id in {"nav-home", "nav-chat"}:
            if button_id == "nav-home" or self.current_title is None:
                self.show_welcome(True)
            else:
                self.show_welcome(False)
            self.query_one("#chat-input", Input).focus()
        elif button_id == "nav-generate":
            self.app.switch_screen("generate")
        elif button_id == "nav-eval":
            self.app.switch_screen("eval")
        elif button_id in {"add-pdf", "add-pdf-plus"}:
            self.open_pdf_modal()
        elif button_id == "send":
            self.submit_question(self.query_one("#chat-input", Input).value)
        elif button_id == "new-conversation":
            self.action_clear_chat()
        elif button_id in CHIPS:
            self.query_one("#chat-input", Input).value = CHIPS[button_id]
            self.query_one("#chat-input", Input).focus()
        elif button_id == "idea":
            self.query_one("#chat-input", Input).value = "What is the test for hydrogen?"
            self.query_one("#chat-input", Input).focus()

    def on_list_view_selected(self, event: ListView.Selected) -> None:
        if event.list_view.id != "conversations":
            return
        index = event.list_view.index
        if index is None or index >= len(self.app.conversations):
            return
        self.query_one("#chat-input", Input).value = self.app.conversations[index]["question"]
        self.query_one("#chat-input", Input).focus()

    def open_pdf_modal(self) -> None:
        self.app.push_screen(PdfScreen(), callback=self._pdf_result)

    def _pdf_result(self, path: str | None) -> None:
        if not path:
            return
        self.query_one("#status-bar", Static).update("Indexing source…")
        self.add_pdf_worker(path)

    @work(exclusive=True, thread=True)
    def add_pdf_worker(self, path: str) -> None:
        app = self.app
        try:
            dest, chunks = pdf_manager.add_and_index(path)
        except Exception as exc:  # noqa: BLE001
            app.call_from_thread(self.show_error, app.friendly_error(exc))
            app.call_from_thread(self.update_status)
            return
        app.call_from_thread(self.pdf_added, dest.name, chunks)

    def pdf_added(self, name: str, chunks: int) -> None:
        try:
            stats = dict(pdf_manager.LAST_IMPORT)
        except Exception:  # noqa: BLE001
            stats = {}
        self.update_sources_count()
        self.show_welcome(False)
        bits = [f"{chunks} chunks"]
        if stats.get("ocr_pages"):
            bits.append(f"{stats['ocr_pages']} OCR pages")
        if stats.get("figures"):
            bits.append(f"{stats['figures']} figures")
        if stats.get("ocr_pending"):
            bits.append(f"{stats['ocr_pending']} pages pending")
        self.query_one("#conversation", RichLog).write(
            f"[green]Added {escape(name)} ({', '.join(bits)}).[/]"
        )
        self.update_status()

    def action_toggle_level(self) -> None:
        app = self.app
        app.level = LEVELS[(LEVELS.index(app.level) + 1) % len(LEVELS)]
        self.update_status()

    def action_toggle_fallback(self) -> None:
        self.app.fallback = not self.app.fallback
        self.update_status()

    def action_toggle_offline(self) -> None:
        self.app.offline = not self.app.offline
        self.update_status()

    def action_toggle_chunks(self) -> None:
        panel = self.query_one("#chunks-panel")
        panel.display = not panel.display

    def action_clear_chat(self) -> None:
        self.query_one("#conversation", RichLog).clear()
        self.query_one("#conversation", RichLog).write("[dim]New conversation.[/]")
        self.query_one("#chunks-panel", Static).update("Chunks used\n—")
        self.current_title = None
        self.last_result = None
        self.set_breadcrumb("New chat")
        self.show_welcome(True)
        self.update_status()


class PdfScreen(ModalScreen[str | None]):
    BINDINGS = [Binding("escape", "dismiss_modal", "Cancel")]

    def compose(self) -> ComposeResult:
        with Vertical(id="pdf-dialog"):
            yield Static("[bold]Add a source[/]")
            yield Static(
                f"PDF / photo / note · {pdf_manager.MAX_PDF_MB} MB per file · "
                f"{pdf_manager.MAX_PDFS} files max · "
                f"{pdf_manager.MAX_TOTAL_MB} MB total",
                id="pdf-help",
            )
            yield Input(placeholder="/path/to/source.pdf, photo.png, notes.md", id="pdf-path")
            yield Static("", id="pdf-error")
            with Horizontal():
                yield Button("Add PDF", id="pdf-add", variant="primary")
                yield Button("Cancel", id="pdf-cancel")
        yield Footer()

    def on_button_pressed(self, event: Button.Pressed) -> None:
        if event.button.id == "pdf-cancel":
            self.dismiss(None)
        elif event.button.id == "pdf-add":
            self._submit()

    def on_input_submitted(self, event: Input.Submitted) -> None:
        self._submit()

    def _submit(self) -> None:
        path = self.query_one("#pdf-path", Input).value.strip()
        if not path:
            self.query_one("#pdf-error", Static).update("Enter a PDF path.")
            return
        self.dismiss(path)

    def action_dismiss_modal(self) -> None:
        self.dismiss(None)


class QuestionItem(ListItem):
    def __init__(self, item: dict[str, Any]) -> None:
        super().__init__()
        self.item = item
        self.revealed = False

    def compose(self) -> ComposeResult:
        source = self.item.get("source_id", "0620_syllabus")
        yield Static(f"[bold]{escape(self.item['question'])}[/]")
        yield Static(
            f"[dim]Source {source}, Section {self.item['section']}, "
            f"p. {self.item['page']}[/]",
            classes="meta",
        )
        yield Static(f"[green]{escape(self.item['answer'])}[/]", classes="answer")

    def on_mount(self) -> None:
        self.query_one(".answer").display = False

    def toggle(self) -> None:
        self.revealed = not self.revealed
        self.query_one(".answer").display = self.revealed


class GenerateScreen(Screen):
    BINDINGS = [
        Binding("ctrl+r", "generate", "Generate"),
        Binding("ctrl+t", "toggle_answer", "Reveal"),
    ]

    def compose(self) -> ComposeResult:
        yield Header(show_clock=True)
        with Horizontal(id="gen-controls"):
            yield Input(placeholder="Section, e.g. 9.4", id="gen-section")
            yield Input(value="3", placeholder="N", id="gen-n")
            yield Input(placeholder="source_id (optional)", id="gen-source")
            yield Button("Generate", id="gen-run")
        yield Static("Pick a section and press Generate.", id="gen-status")
        yield ListView(id="gen-list")
        yield Footer()

    def on_button_pressed(self, event: Button.Pressed) -> None:
        if event.button.id == "gen-run":
            self.action_generate()

    def action_generate(self) -> None:
        section = self.query_one("#gen-section", Input).value.strip()
        source = self.query_one("#gen-source", Input).value.strip() or None
        try:
            n = int(self.query_one("#gen-n", Input).value.strip() or "3")
        except ValueError:
            self.query_one("#gen-status", Static).update("[red]N must be a number.[/]")
            return
        if not section:
            self.query_one("#gen-status", Static).update("[red]Enter a section number.[/]")
            return
        if not 1 <= n <= 20:
            self.query_one("#gen-status", Static).update("[red]N must be 1–20.[/]")
            return
        self.query_one("#gen-status", Static).update("[yellow]Generating…[/]")
        self.run_generate(section, n, source)

    @work(exclusive=True, thread=True)
    def run_generate(self, section: str, n: int, source: str | None) -> None:
        app = self.app
        try:
            result = (
                generate_offline(section, n=n, source_id=source)
                if app.offline
                else generate.generate_live(section, n=n, source_id=source)
            )
        except Exception as exc:  # noqa: BLE001
            app.call_from_thread(self.show_error, app.friendly_error(exc))
            return
        app.call_from_thread(self.show_questions, result)

    def show_error(self, message: str) -> None:
        self.query_one("#gen-status", Static).update(f"[bold red]{escape(message)}[/]")

    def show_questions(self, result: dict[str, Any]) -> None:
        section = result.get("section")
        self.query_one("#gen-status", Static).update(
            f"[green]Generated {result.get('n', 0)} questions for section {section}.[/]"
        )
        list_view = self.query_one("#gen-list", ListView)
        list_view.clear()
        for item in result.get("questions", []):
            list_view.append(QuestionItem(item))
        list_view.focus()

    def action_toggle_answer(self) -> None:
        list_view = self.query_one("#gen-list", ListView)
        if list_view.index is None:
            return
        item = list_view.children[list_view.index]
        if isinstance(item, QuestionItem):
            item.toggle()


class FailureItem(ListItem):
    def __init__(self, row: dict[str, Any], entry: dict[str, Any]) -> None:
        super().__init__()
        self.row = row
        self.entry = entry

    def compose(self) -> ComposeResult:
        yield Label(f"{self.row['id']} — {self.row['question']}")


class EvalScreen(Screen):
    BINDINGS = [
        Binding("ctrl+r", "run_live", "Run live"),
        Binding("ctrl+o", "run_offline", "Run offline"),
    ]

    def compose(self) -> ComposeResult:
        yield Header(show_clock=True)
        with Horizontal(id="eval-controls"):
            yield Button("Run live eval", id="eval-live")
            yield Button("Run offline eval", id="eval-offline")
        yield ProgressBar(total=28, show_eta=True, id="eval-progress")
        yield RichLog(id="eval-log", markup=True, wrap=True, highlight=True)
        yield Static("Select a failure to see details.", id="eval-detail")
        yield ListView(id="eval-failures")
        yield Footer()

    def on_button_pressed(self, event: Button.Pressed) -> None:
        if event.button.id == "eval-live":
            self.run_eval(False)
        elif event.button.id == "eval-offline":
            self.run_eval(True)

    def action_run_live(self) -> None:
        self.run_eval(False)

    def action_run_offline(self) -> None:
        self.run_eval(True)

    @work(exclusive=True, thread=True)
    def run_eval(self, offline: bool) -> None:
        app = self.app
        self.app.call_from_thread(self.prepare_eval, offline)
        try:
            entries = run_eval.load_golden()
            settings = app.settings or offline_settings()
            result = run_eval.evaluate(
                entries,
                offline=offline,
                settings=settings,
                on_progress=lambda i, total, row: app.call_from_thread(
                    self.progress_row, i, total, row
                ),
            )
        except Exception as exc:  # noqa: BLE001
            app.call_from_thread(self.show_eval_error, app.friendly_error(exc))
            return
        app.call_from_thread(self.show_summary, result)

    def prepare_eval(self, offline: bool) -> None:
        mode = "offline" if offline else "live"
        self.query_one("#eval-log", RichLog).clear()
        self.query_one("#eval-log", RichLog).write(f"[bold]Running {mode} eval…[/]")
        self.query_one("#eval-progress", ProgressBar).update(total=28, progress=0)
        self.query_one("#eval-failures", ListView).clear()
        self.query_one("#eval-detail", Static).update("Running…")

    def progress_row(self, index: int, total: int, row: dict[str, Any]) -> None:
        progress = self.query_one("#eval-progress", ProgressBar)
        progress.update(total=total, progress=index)
        if row["answer_ok"] is None and row["citation_ok"] is None:
            self.query_one("#eval-log", RichLog).write(f"[dim]{row['id']} skipped[/]")
            return
        ok = all(
            value is not False
            for value in (row["answer_ok"], row["citation_ok"], row["refusal_ok"])
        )
        colour = "green" if ok else "red"
        mark = "PASS" if ok else "FAIL"
        self.query_one("#eval-log", RichLog).write(
            f"[{colour}]{mark}[/] {row['id']} ({row['type']}) — {escape(row['reason'][:80])}"
        )

    def show_summary(self, result: dict[str, Any]) -> None:
        totals = result["totals"]
        log = self.query_one("#eval-log", RichLog)
        log.write("\n[bold]Final scores[/]")
        log.write(
            f"answer: {totals['correct_answer']}/{totals['normal_and_tricky']}  "
            f"citation: {totals['correct_citation']}/{totals['normal_and_tricky']}  "
            f"both: {totals['answer_and_citation']}/{totals['normal_and_tricky']}  "
            f"refusal: {totals['correct_refusal']}/{totals['out_of_scope']}  "
            f"fallback: {totals['fallback_answer']}/{totals['fallback']}  "
            f"fallback label: {totals['fallback_label']}/{totals['fallback']}"
        )
        failures = self.query_one("#eval-failures", ListView)
        failures.clear()
        for result_row in result["results"]:
            row = next((r for r in result["rows"] if r["id"] == result_row["entry"]["id"]), None)
            if row is None:
                continue
            if row["answer_ok"] is False or row["citation_ok"] is False or row["refusal_ok"] is False:
                failures.append(FailureItem(row, result_row["entry"]))
        self.query_one("#eval-detail", Static).update(
            f"Done. {len(failures)} failure(s). Select one to inspect."
        )

    def show_eval_error(self, message: str) -> None:
        self.query_one("#eval-log", RichLog).write(f"[bold red]{escape(message)}[/]")
        self.query_one("#eval-detail", Static).update("Eval stopped.")

    def on_list_view_selected(self, event: ListView.Selected) -> None:
        item = event.item
        if not isinstance(item, FailureItem):
            return
        row = item.row
        entry = item.entry
        expected = entry.get("expected_answer_points") or entry.get("expected_behavior")
        self.query_one("#eval-detail", Static).update(
            f"[bold]{row['id']}[/] {row['question']}\n"
            f"[red]Said:[/] {escape(row['answer'][:500])}\n"
            f"[green]Expected:[/] {escape(str(expected))}\n"
            f"[yellow]Class:[/] {escape(row['classification'])}"
        )


def main() -> None:
    EmpoApp().run()


if __name__ == "__main__":
    main()
