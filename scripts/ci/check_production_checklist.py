#!/usr/bin/env python3
"""Count real Markdown task-list items outside fenced examples."""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path


TASK_LINE = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+\[([^\]]*)\](.*)$")
FENCE_LINE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")


class ChecklistFormatError(ValueError):
    """Raised when checklist markup is ambiguous and cannot be counted safely."""


@dataclass(frozen=True)
class Task:
    line: int
    text: str
    completed: bool


@dataclass(frozen=True)
class TaskCounts:
    total: int
    open_count: int
    completed_count: int
    open_tasks: list[Task]


def count_tasks(markdown: str) -> TaskCounts:
    """Count valid task-list items; reject malformed task markers or open fences."""
    tasks: list[Task] = []
    fence_char: str | None = None
    fence_length = 0

    for line_number, line in enumerate(markdown.splitlines(), start=1):
        fence_match = FENCE_LINE.match(line)
        if fence_char is not None:
            if fence_match:
                marker = fence_match.group(1)
                trailing = fence_match.group(2)
                if marker[0] == fence_char and len(marker) >= fence_length and not trailing.strip():
                    fence_char = None
                    fence_length = 0
            continue

        if fence_match:
            marker = fence_match.group(1)
            info = fence_match.group(2)
            if marker[0] == "`" and "`" in info:
                raise ChecklistFormatError(f"Invalid backtick fence info string at line {line_number}.")
            fence_char = marker[0]
            fence_length = len(marker)
            continue

        task_match = TASK_LINE.match(line)
        if task_match:
            state = task_match.group(1)
            remainder = task_match.group(2)
            description = remainder.strip()
            if state not in (" ", "x", "X"):
                raise ChecklistFormatError(f"Invalid task marker at line {line_number}: [{state}].")
            if not remainder[:1].isspace() or not description:
                raise ChecklistFormatError(f"Task item at line {line_number} has no description.")
            tasks.append(Task(line_number, description, state.lower() == "x"))

    if fence_char is not None:
        raise ChecklistFormatError("Checklist contains an unclosed fenced code block.")

    open_tasks = [task for task in tasks if not task.completed]
    return TaskCounts(
        total=len(tasks),
        open_count=len(open_tasks),
        completed_count=len(tasks) - len(open_tasks),
        open_tasks=open_tasks,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=Path(__file__).resolve().parents[2] / "PRODUCTION_CHECKLIST.md")
    args = parser.parse_args(argv)

    try:
        markdown = args.file.read_text(encoding="utf-8")
        counts = count_tasks(markdown)
    except OSError as error:
        print(f"FAIL: Could not read checklist: {error}", file=sys.stderr)
        return 2
    except ChecklistFormatError as error:
        print(f"FAIL: Checklist format is ambiguous: {error}", file=sys.stderr)
        return 2

    item_label = "task item" if counts.total == 1 else "task items"
    print(f"Checklist accounting: {counts.completed_count} complete, {counts.open_count} open ({counts.total} real {item_label}).")
    if counts.total == 0:
        print("FAIL: No Markdown task items found; checklist cannot be treated as complete.", file=sys.stderr)
        return 1
    if counts.open_tasks:
        print("FAIL: Production checklist still contains open requirements.", file=sys.stderr)
        for task in counts.open_tasks[:10]:
            print(f"line {task.line}: {task.text}")
        if len(counts.open_tasks) > 10:
            print(f"... and {len(counts.open_tasks) - 10} more open item(s).")
        return 1

    print("PASS: All parsed checklist tasks are marked complete.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
