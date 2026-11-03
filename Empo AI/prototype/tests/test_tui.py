"""Textual pilot tests for the Empo TUI (offline mode, no model calls)."""

from __future__ import annotations

import asyncio

from tui import EmpoApp, offline_settings


def run(coro):
    return asyncio.run(coro)


def test_app_starts() -> None:
    async def scenario() -> None:
        app = EmpoApp(offline=True, fallback=False, settings=offline_settings())
        async with app.run_test(size=(120, 40)) as pilot:
            await pilot.pause()
            assert type(app.screen).__name__ == "ChatScreen"
            status = app.screen.query_one("#status-bar").content
            assert "model:" in str(status)
            assert "fallback: off" in str(status)

    run(scenario())


def test_offline_question_shows_answer_with_citation() -> None:
    async def scenario() -> None:
        app = EmpoApp(offline=True, fallback=False, settings=offline_settings())
        async with app.run_test(size=(120, 40)) as pilot:
            await pilot.pause()
            input_box = app.screen.query_one("#chat-input")
            input_box.value = "What is the test for hydrogen?"
            await pilot.press("enter")
            await pilot.pause(1)
            result = app.screen.last_result
            assert result is not None
            assert result["answer"].strip()
            assert result["citations"]
            assert any(citation["valid"] for citation in result["citations"])

    run(scenario())


def test_toggle_fallback_changes_status_bar() -> None:
    async def scenario() -> None:
        app = EmpoApp(offline=True, fallback=False, settings=offline_settings())
        async with app.run_test(size=(120, 40)) as pilot:
            await pilot.pause()
            await pilot.press("ctrl+f")
            await pilot.pause()
            status = app.screen.query_one("#status-bar").content
            assert "fallback: on" in str(status)

    run(scenario())
