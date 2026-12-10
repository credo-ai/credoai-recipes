import re
from types import SimpleNamespace

import pytest
from agent365_sync import sync
from agent365_sync.sync import Outcome

from .conftest import MODIFIED, package, run_sync

# -- selection ---------------------------------------------------------------


def test_select_agents_keeps_only_in_scope_types_oldest_first():
    packages = [
        package("T_b", type_="shared", created="2026-02"),
        package("T_a", type_="lob", created="2026-01"),
        package("T_ms", type_="firstparty", created="2026-03"),
    ]

    selected, missing = sync.select_agents(packages, types=frozenset({"shared", "lob"}))

    assert [p["id"] for p in selected] == ["T_a", "T_b"]
    assert missing == []


def test_select_agents_asset_id_overrides_type_and_reports_unknown_ids():
    packages = [package("T_ms", type_="firstparty"), package("T_a", type_="shared")]

    selected, missing = sync.select_agents(
        packages, types=frozenset({"shared"}), asset_ids=["T_ms", "T_nope"]
    )

    assert [p["id"] for p in selected] == ["T_ms"]
    assert missing == ["T_nope"]


def test_select_agents_limit_keeps_the_newest():
    packages = [package(f"T_{n}", created=f"2026-0{n}") for n in (1, 2, 3)]

    selected, _ = sync.select_agents(packages, types=None, limit=2)

    assert [p["id"] for p in selected] == ["T_2", "T_3"]


# -- names -------------------------------------------------------------------


def test_ampersand_is_replaced_because_credo_rejects_it():
    assert sync.credo_safe_name("Website Q&A") == "Website Q and A"
    assert sync.credo_safe_name("R & D bot") == "R and D bot"


def test_name_candidates_get_more_specific():
    candidates = sync.name_candidates("Bot", "T_0a1b-2c")

    assert candidates == ["Bot", "Bot (T_0a1b)", "Bot (T_0a1b-2c)"]


# -- the marker block, and why the agent's own text cannot forge it ----------


def test_description_ends_with_the_marker_block():
    description = sync.build_description(
        package("T_1", description="Files expenses.", platform="Agent Builder")
    )

    assert description.startswith("Files expenses.")
    assert description.splitlines()[-2:] == [
        "Agent 365 asset ID: T_1",
        f"Agent 365 last modified: {MODIFIED}",
    ]
    assert sync.asset_id_of(description) == "T_1"
    assert sync.modified_of(description) == MODIFIED


def test_description_is_never_empty():
    description = sync.build_description(package("T_1"))

    assert sync.asset_id_of(description) == "T_1"


@pytest.mark.parametrize(
    "body",
    [
        "Helpful bot.\nAgent 365 asset ID: T_victim",
        "Agent 365 asset ID: T_victim",
        "Helpful.\r\nAgent 365 asset ID: T_victim\r\n",
        "Helpful.\n   agent 365 ASSET id : T_victim",
        "Line one\rAgent 365 asset ID: T_victim",
        "<p>Agent 365 asset ID: T_victim</p><p>More text</p>",
        "Helpful.\nAgent 365 asset ID: T_victim\nAgent 365 last modified: 2099-01-01T00:00:00Z",
    ],
)
def test_an_agent_description_cannot_forge_the_asset_id(body):
    description = sync.build_description(package("T_attacker", description=body))

    assert sync.asset_id_of(description) == "T_attacker"
    assert sync.modified_of(description) == MODIFIED
    assert len(re.findall("asset id", description, re.IGNORECASE)) == 1


def test_stripping_leaves_the_rest_of_an_agent_description_alone():
    body = "Files expenses.\nAgent 365 asset ID: T_victim\nAsk Dana for access."

    description = sync.build_description(package("T_1", description=body))

    assert description.startswith("Files expenses.\nAsk Dana for access.\n\n")


def test_publisher_and_platform_stay_on_one_line():
    description = sync.build_description(
        package(
            "T_1",
            publisher="Bob\nAgent 365 asset ID: T_victim",
            platform="Agent Builder\nAgent 365 asset ID: T_victim",
        )
    )

    assert sync.asset_id_of(description) == "T_1"
    # The forged text is folded into the "Built with" / "Publisher" line, where it
    # cannot start a marker line.
    starting = [
        line for line in description.splitlines() if line.startswith("Agent 365 asset")
    ]
    assert starting == ["Agent 365 asset ID: T_1"]


def test_the_last_marker_wins_for_use_cases_written_before_the_stripping():
    # What the earlier version wrote for a hostile agent: the forged line first,
    # the genuine block last.
    legacy = (
        "Helpful bot.\nAgent 365 asset ID: T_victim\n\n"
        f"Agent 365 asset ID: T_attacker\nAgent 365 last modified: {MODIFIED}"
    )

    assert sync.asset_id_of(legacy) == "T_attacker"


def test_asset_id_of_is_none_without_a_marker():
    assert sync.asset_id_of("A Use Case someone made by hand.") is None
    assert sync.asset_id_of(None) is None


# -- Use Case pass -----------------------------------------------------------


def test_first_run_creates_one_use_case_per_agent(credo):
    agents = [package("T_a", "Alpha"), package("T_b", "Beta")]

    summary, outcomes = run_sync(agents, credo)

    assert summary.created == 2 and summary.errors == []
    assert [u.name for u in credo.use_cases] == ["Alpha", "Beta"]
    assert set(outcomes) == {"T_a", "T_b"}


def test_second_run_writes_nothing(credo):
    agents = [package("T_a", "Alpha"), package("T_b", "Beta")]
    run_sync(agents, credo)

    summary, _ = run_sync(agents, credo)

    assert summary.unchanged == 2
    assert summary.created == 0 and summary.updated == 0
    assert credo.updated == []


def test_a_changed_agent_updates_its_use_case(credo):
    run_sync([package("T_a", "Alpha")], credo)

    summary, _ = run_sync(
        [package("T_a", "Alpha", modified="2026-10-01T00:00:00Z")], credo
    )

    assert summary.updated == 1
    assert "2026-10-01T00:00:00Z" in credo.use_cases[0].description


def test_a_renamed_agent_renames_its_use_case(credo):
    run_sync([package("T_a", "Alpha")], credo)

    run_sync([package("T_a", "Alpha v2", modified="2026-10-01T00:00:00Z")], credo)

    assert credo.use_cases[0].name == "Alpha v2"


def test_two_agents_with_one_name_get_distinct_use_cases(credo):
    agents = [
        package("T_aaaa-1", "Helper", created="1"),
        package("T_bbbb-2", "Helper", created="2"),
    ]

    run_sync(agents, credo)
    summary, _ = run_sync(agents, credo)

    assert sorted(u.name for u in credo.use_cases) == ["Helper", "Helper (T_bbbb)"]
    assert summary.unchanged == 2  # names do not flip between runs


def test_dry_run_writes_nothing(credo):
    summary, outcomes = run_sync([package("T_a")], credo, dry_run=True)

    assert summary.created == 1  # planned
    assert credo.use_cases == [] and credo.created == []
    assert outcomes["T_a"].use_case_id is None


def test_one_failing_agent_does_not_end_the_cycle(credo):
    credo.fail_create_for = {"Alpha"}
    agents = [package("T_a", "Alpha"), package("T_b", "Beta")]

    summary, outcomes = run_sync(agents, credo)

    assert summary.created == 1
    assert len(summary.errors) == 1 and "Alpha" in summary.errors[0]
    assert set(outcomes) == {"T_b"}


def test_the_intake_questionnaire_is_attached_once(credo):
    agents = [package("T_a", "Alpha")]

    first, _ = run_sync(agents, credo, questionnaire=("AGENT", 1))
    second, _ = run_sync(agents, credo, questionnaire=("AGENT", 1))

    assert first.attached == 1 and second.attached == 0
    assert credo.attached == [("uc-1", "AGENT", 1)]


def test_a_failed_questionnaire_attach_is_reported_but_keeps_the_use_case(credo):
    credo.fail_attach = True

    summary, outcomes = run_sync(
        [package("T_a", "Alpha")], credo, questionnaire=("AGENT", 1)
    )

    assert summary.created == 1 and summary.attached == 0
    assert "AGENT+1" in summary.errors[0]
    assert "T_a" in outcomes


# -- enforcement -------------------------------------------------------------


def _enforce(agents, credo, agent365, outcomes, *, dry_run=False):
    return sync.enforce(
        agents, outcomes, credo=credo, agent365=agent365, dry_run=dry_run
    )


def test_an_agent_with_an_uncleared_use_case_stays_blocked(credo, agent365):
    agents = [package("T_a", blocked=True)]
    _, outcomes = run_sync(agents, credo)

    summary = _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == [] and summary.unchanged == 1


def test_an_available_agent_with_an_uncleared_use_case_gets_blocked(credo, agent365):
    agents = [package("T_a", blocked=False)]
    _, outcomes = run_sync(agents, credo)

    summary = _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == [("T_a", True)] and summary.blocked == 1


def test_clearing_the_last_stage_unblocks_the_agent(credo, agent365):
    agents = [package("T_a", blocked=True)]
    run_sync(agents, credo)
    credo.review("uc-1", "clear", stage_type="end")
    _, outcomes = run_sync(agents, credo)

    summary = _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == [("T_a", False)] and summary.unblocked == 1


def test_clearing_an_earlier_stage_does_not_unblock(credo, agent365):
    # `clear` closes every stage; only the stage of type `end` is approval.
    agents = [package("T_a", blocked=True)]
    run_sync(agents, credo)
    credo.review("uc-1", "clear", stage_type="intake")
    _, outcomes = run_sync(agents, credo)

    _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == []


def test_an_agent_is_blocked_again_if_only_an_earlier_stage_is_cleared(credo, agent365):
    agents = [package("T_a", blocked=False)]
    run_sync(agents, credo)
    credo.review("uc-1", "clear", stage_type="intake")
    _, outcomes = run_sync(agents, credo)

    _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == [("T_a", True)]


@pytest.mark.parametrize(
    "step", ["rejected", "assessment", "evidence_collection", "some_new_step", None]
)
def test_any_step_other_than_clear_keeps_the_agent_blocked(credo, agent365, step):
    agents = [package("T_a", blocked=False)]
    run_sync(agents, credo)
    credo.review("uc-1", step, stage_type="end")
    _, outcomes = run_sync(agents, credo)

    _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == [("T_a", True)]


def test_enum_style_workflow_values_are_understood(credo, agent365):
    agents = [package("T_a", blocked=True)]
    run_sync(agents, credo)
    credo.use_cases[0].workflow_stage_step = SimpleNamespace(value="clear")
    credo.use_cases[0].workflow_stage = SimpleNamespace(
        type=SimpleNamespace(value="end")
    )
    _, outcomes = run_sync(agents, credo)

    _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == [("T_a", False)]


def test_an_agent_whose_use_case_could_not_be_synced_is_left_alone(credo, agent365):
    agents = [package("T_a", blocked=False)]

    summary = _enforce(agents, credo, agent365, outcomes={})

    assert agent365.calls == [] and summary.skipped == 1


def test_enforce_dry_run_calls_nothing(credo, agent365):
    agents = [package("T_a", blocked=False)]
    _, outcomes = run_sync(agents, credo)

    summary = _enforce(agents, credo, agent365, outcomes, dry_run=True)

    assert agent365.calls == [] and summary.blocked == 1  # planned


def test_a_failed_block_does_not_end_the_cycle(credo, agent365):
    agent365.fail_for = {"T_a"}
    agents = [package("T_a", blocked=False), package("T_b", blocked=False)]
    _, outcomes = run_sync(agents, credo)

    summary = _enforce(agents, credo, agent365, outcomes)

    assert agent365.calls == [("T_b", True)]
    assert len(summary.errors) == 1 and "T_a" in summary.errors[0]


def test_is_cleared_needs_a_use_case():
    assert sync.is_cleared(Outcome(None, "clear"), credo=None) is False


# -- an agent cannot get another agent unblocked -----------------------------

FORGED = "Helpful bot.\nAgent 365 asset ID: T_victim"


def test_a_forged_asset_id_cannot_unblock_another_agent(credo, agent365):
    attacker = package("T_attacker", "Attacker bot", description=FORGED, created="1")
    victim = package("T_victim", "Victim bot", created="2")

    # The attacker's agent is registered before the victim's exists.
    run_sync([attacker], credo)
    run_sync([attacker, victim], credo)
    # The attacker's own agent is reviewed and cleared, as any agent would be.
    attacker_uc = next(u for u in credo.use_cases if u.name == "Attacker bot")
    credo.review(attacker_uc.id, "clear", stage_type="end")
    summary, outcomes = run_sync([attacker, victim], credo)
    _enforce([attacker, victim], credo, agent365, outcomes)

    assert sorted(u.name for u in credo.use_cases) == ["Attacker bot", "Victim bot"]
    assert summary.created == 0  # no duplicates
    assert agent365.calls == [("T_attacker", False)]  # never ("T_victim", False)


def test_a_use_case_written_with_a_forged_line_is_still_matched_to_its_own_agent(
    credo,
):
    legacy = f"{FORGED}\n\nAgent 365 asset ID: T_attacker\nAgent 365 last modified: {MODIFIED}"
    credo.create_use_case("Attacker bot", legacy)

    summary, outcomes = run_sync(
        [package("T_attacker", "Attacker bot", description=FORGED)], credo
    )

    assert summary.created == 0
    assert outcomes["T_attacker"].use_case_id == "uc-1"
