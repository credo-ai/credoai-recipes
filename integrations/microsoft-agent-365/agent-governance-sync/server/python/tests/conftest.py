"""Shared fakes. Tests are fully offline: no Credo AI, no Microsoft, no network."""

import itertools
from types import SimpleNamespace

import pytest
from agent365_sync import sync

MODIFIED = "2026-09-24T15:50:07.1408663Z"


def package(
    asset_id: str,
    name: str | None = None,
    *,
    description: str = "",
    blocked: bool = True,
    modified: str = MODIFIED,
    created: str | None = None,
    type_: str = "shared",
    **extra,
) -> dict:
    """One catalog package, shaped like Graph's list response."""
    return {
        "id": asset_id,
        "displayName": name or asset_id,
        "longDescription": description,
        "isBlocked": blocked,
        "lastModifiedDateTime": modified,
        "createdDateTime": created or asset_id,
        "type": type_,
        **extra,
    }


class FakeCredo:
    """Stands in for CredoClient. Like Credo AI, it refuses a duplicate Use Case
    name, and a Use Case's workflow only moves when a test calls `review`."""

    def __init__(self):
        self._ids = itertools.count(1)
        self.use_cases: list[SimpleNamespace] = []
        self.created: list[tuple[str, str]] = []
        self.updated: list[tuple[str, dict]] = []
        self.attached: list[tuple[str, str, int]] = []
        self.fail_create_for: set[str] = set()
        self.fail_attach = False

    def _get(self, use_case_id: str) -> SimpleNamespace:
        return next(u for u in self.use_cases if u.id == use_case_id)

    def list_use_cases(self) -> list:
        return list(self.use_cases)

    def create_use_case(self, name: str, description: str):
        if name in self.fail_create_for:
            raise RuntimeError("500 server error")
        if any(u.name.casefold() == name.casefold() for u in self.use_cases):
            raise RuntimeError("422 name already taken")
        use_case = SimpleNamespace(
            id=f"uc-{next(self._ids)}",
            name=name,
            description=description,
            questionnaire_ids=[],
            workflow_stage_step=None,
            workflow_stage=SimpleNamespace(type="intake"),
        )
        self.use_cases.append(use_case)
        self.created.append((name, description))
        return use_case

    def update_use_case(self, use_case_id: str, attrs: dict):
        self.updated.append((use_case_id, attrs))
        use_case = self._get(use_case_id)
        for key, value in attrs.items():
            setattr(use_case, key, value)
        return use_case

    def attach_questionnaire(self, use_case_id: str, key: str, version: int):
        if self.fail_attach:
            raise RuntimeError("404 questionnaire not found")
        self.attached.append((use_case_id, key, version))
        self._get(use_case_id).questionnaire_ids.append(f"{key}+{version}")

    def get_workflow(self, use_case_id: str):
        use_case = self._get(use_case_id)
        return SimpleNamespace(
            workflow_stage=use_case.workflow_stage,
            workflow_stage_step=use_case.workflow_stage_step,
        )

    # -- test helper: what a reviewer does in the Governance App -----------

    def review(self, use_case_id: str, step: str, stage_type: str = "end") -> None:
        use_case = self._get(use_case_id)
        use_case.workflow_stage_step = step
        use_case.workflow_stage = SimpleNamespace(type=stage_type)


class FakeAgent365:
    """Records every block/unblock call Microsoft would receive."""

    def __init__(self):
        self.calls: list[tuple[str, bool]] = []
        self.fail_for: set[str] = set()

    def set_blocked(self, asset_id: str, blocked: bool) -> None:
        if asset_id in self.fail_for:
            raise RuntimeError("block failed (403)")
        self.calls.append((asset_id, blocked))


@pytest.fixture
def credo() -> FakeCredo:
    return FakeCredo()


@pytest.fixture
def agent365() -> FakeAgent365:
    return FakeAgent365()


def run_sync(agents, credo, *, dry_run=False, questionnaire=None):
    """One Use Case pass, read-then-write exactly as the CLI does it."""
    return sync.sync_use_cases(
        agents,
        credo=credo,
        use_cases=credo.list_use_cases(),
        questionnaire=questionnaire,
        dry_run=dry_run,
    )
