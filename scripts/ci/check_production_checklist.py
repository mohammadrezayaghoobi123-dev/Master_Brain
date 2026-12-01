#!/usr/bin/env python3
"""Count real Markdown task-list items outside fenced code examples."""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path


TASK_PATTERN = re.compile(r"^\s*(?:[-*+] |\d+\. )\[([ xX])\]\s+(.+?)\s*$")
FENCE_PATTERN = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")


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
    """Count Markdown checkboxes, excluding fenced code blocks."""
    tasks: list[Task] = []
    fence_char: str | None = None
    fence_length = 0

    for line_number, line in enumerate(markdown.splitlines(), start=1):
        fence_match = FENCE_PATTERN.match(line)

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
            fence_char = marker[0]
            fence_length = len(marker)
            continue

        task_match = TASK_PATTERN.match(line)
        if task_match:
            tasks.append(
                Task(
                    line=line_number,
                    text=task_match.group(2),
                    completed=task_match.group(1).lower() == "x",
                )
            )

    open_tasks = [task for task in tasks if not task.completed]
    completed_count = len(tasks) - len(open_tasks)
    return TaskCounts(
        total=len(tasks),
        open_count=len(open_tasks),
        completed_count=completed_count,
        open_tasks=open_tasks,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    default_file = Path(__file__).resolve().parents[2] / "PRODUCTION_CHECKLIST.md"
    parser.add_argument("--file", type=Path, default=default_file)
    args = parser.parse_args(argv)

    try:
        markdown = args.file.read_text(encoding="utf-8")
    except OSError:
        print(f"ERROR: Could not read checklist: {args.file}")
        return 2

    counts = count_tasks(markdown)
    print(
        f"Checklist accounting: {counts.completed_count} complete, "
        f"{counts.open_count} open ({counts.total} real task items)."
    )

    if counts.total == 0:
        print("FAIL: No Markdown task items found; checklist cannot be treated as complete.")
        return 1

    if counts.open_tasks:
        print("FAIL: Production checklist still contains open requirements.")
        for task in counts.open_tasks[:10]:
            print(f"line {task.line}: {task.text}")
        if len(counts.open_tasks) > 10:
            print(f"... and {len(counts.open_tasks) - 10} more open item(s).")
        return 1

    print("PASS: All parsed checklist tasks are marked complete.")
    return 0


if __name__ == "__main__":
    sys.exit(main())