import httpx
import pytest
from agent365_sync import agent365
from agent365_sync.agent365 import Agent365Client, Agent365Error, explain

CATALOG = "/v1.0/copilot/admin/catalog/packages"


class FakeDelegated:
    """Stands in for DelegatedAuth: always signed in."""

    def get_access_token(self) -> str:
        return "delegated-token"


def make_client(graph, *, delegated=None, token_response=None):
    """A client whose HTTP is answered by `graph(request)`. Entra's token
    endpoint is answered here, so each test only describes Graph's behaviour."""
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if request.url.host == "login.microsoftonline.com":
            return token_response or httpx.Response(
                200, json={"access_token": "app-token"}
            )
        return graph(request)

    client = Agent365Client(
        "tenant",
        "client",
        "secret",
        delegated=delegated,
        http=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    return client, seen


@pytest.fixture
def sleeps(monkeypatch) -> list[int]:
    waited: list[int] = []
    monkeypatch.setattr(agent365.time, "sleep", waited.append)
    return waited


# -- explain -----------------------------------------------------------------


def test_explain_a_catalog_403_points_at_the_application_permission():
    message = explain(403, "")

    assert "CopilotPackages.Read.All" in message and "Application" in message


def test_explain_a_license_403_says_so():
    assert "no Microsoft Agent 365 license" in explain(
        403, "Tenant is not licensed for Agent 365"
    )


def test_explain_a_block_403_points_at_the_admin_role_not_the_catalog_permission():
    message = explain(403, "", signed_in=True)

    assert "AI Administrator" in message and "CopilotPackages.ReadWrite.All" in message
    assert "Application" not in message


def test_explain_a_424_says_to_log_in():
    assert "--login" in explain(424, "")


# -- retry -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("3", 3),
        ("9999", 60),
        ("-5", 0),
        ("Wed, 21 Oct 2026 07:28:00 GMT", 2),
        (None, 2),
    ],
)
def test_retry_wait(header, expected):
    headers = {"Retry-After": header} if header is not None else {}

    wait = agent365._retry_wait(httpx.Response(429, headers=headers), attempt=1)

    assert wait == expected


def test_a_throttled_call_is_retried(sleeps):
    answers = iter(
        [
            httpx.Response(429, headers={"Retry-After": "3"}),
            httpx.Response(200, json={"value": [{"id": "T_1"}]}),
        ]
    )
    client, _ = make_client(lambda request: next(answers))

    assert client.list_packages() == [{"id": "T_1"}]
    assert sleeps == [3]


@pytest.mark.usefixtures("sleeps")
def test_a_date_valued_retry_after_does_not_crash_the_run():
    answers = iter(
        [
            httpx.Response(
                503, headers={"Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT"}
            ),
            httpx.Response(200, json={"value": []}),
        ]
    )
    client, _ = make_client(lambda request: next(answers))

    assert client.list_packages() == []


def test_throttling_that_never_ends_is_reported(sleeps):
    client, _ = make_client(lambda request: httpx.Response(429))

    with pytest.raises(Agent365Error, match="429"):
        client.list_packages()
    assert len(sleeps) == 3


# -- catalog -----------------------------------------------------------------


def test_list_packages_follows_next_links_and_filters_once():
    def graph(request):
        if "page2" in str(request.url):
            return httpx.Response(200, json={"value": [{"id": "T_2"}]})
        return httpx.Response(
            200,
            json={
                "value": [{"id": "T_1"}],
                "@odata.nextLink": f"https://graph.microsoft.com{CATALOG}?$skiptoken=page2",
            },
        )

    client, seen = make_client(graph)

    assert [p["id"] for p in client.list_packages()] == ["T_1", "T_2"]
    graph_calls = [r for r in seen if r.url.host == "graph.microsoft.com"]
    assert "$filter" in graph_calls[0].url.params
    assert "$filter" not in graph_calls[1].url.params
    assert graph_calls[0].headers["Authorization"] == "Bearer app-token"


def test_a_403_on_the_catalog_names_the_permission():
    client, _ = make_client(lambda request: httpx.Response(403, text=""))

    with pytest.raises(Agent365Error, match=r"CopilotPackages\.Read\.All"):
        client.list_packages()


def test_wrong_app_credentials_are_reported_without_the_trace_id():
    refusal = httpx.Response(
        401,
        json={
            "error": "invalid_client",
            "error_description": "AADSTS7000215: Invalid client secret.\r\n"
            "Trace ID: 1234\r\nTimestamp: now",
        },
    )
    client, _ = make_client(lambda request: httpx.Response(200), token_response=refusal)

    with pytest.raises(Agent365Error) as excinfo:
        client.list_packages()

    assert "invalid_client" in str(excinfo.value)
    assert "Trace ID" not in str(excinfo.value)


# -- block and unblock -------------------------------------------------------


def test_blocking_needs_a_signed_in_admin():
    client, _ = make_client(lambda request: httpx.Response(204))

    with pytest.raises(Agent365Error, match="signed-in admin"):
        client.set_blocked("T_1", True)


@pytest.mark.parametrize(("blocked", "action"), [(True, "block"), (False, "unblock")])
def test_block_and_unblock_use_the_admin_token_not_the_app_token(blocked, action):
    client, seen = make_client(
        lambda request: httpx.Response(204), delegated=FakeDelegated()
    )

    client.set_blocked("T_1", blocked)

    (call,) = seen  # no Entra app-token request: it was never needed
    assert call.method == "POST"
    assert call.url.path == f"/beta/copilot/admin/catalog/packages/T_1/{action}"
    assert call.headers["Authorization"] == "Bearer delegated-token"


def test_a_403_on_block_points_at_the_admin_role():
    client, _ = make_client(
        lambda request: httpx.Response(403, text=""), delegated=FakeDelegated()
    )

    with pytest.raises(Agent365Error) as excinfo:
        client.set_blocked("T_1", True)

    assert "AI Administrator" in str(excinfo.value)
    assert "Application" not in str(excinfo.value)
