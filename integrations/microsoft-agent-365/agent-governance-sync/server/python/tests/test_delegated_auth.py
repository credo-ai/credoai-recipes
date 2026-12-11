import base64
import json
import os
import stat
import sys
import time

import httpx
import pytest
from agent365_sync import delegated_auth
from agent365_sync.delegated_auth import (
    DelegatedAuth,
    DelegatedAuthError,
    DelegatedLoginRequired,
)


@pytest.fixture
def cache(tmp_path):
    return tmp_path / "token.json"


@pytest.fixture
def auth(cache) -> DelegatedAuth:
    return DelegatedAuth("tenant", "client", cache)


def write_cache(cache, **overrides):
    data = {
        "access_token": "old-access",
        "refresh_token": "old-refresh",
        "expires_at": time.time() - 10,  # expired
        "username": "admin@example.com",
        **overrides,
    }
    cache.write_text(json.dumps(data))


def answer_with(monkeypatch, *responses):
    """Replace the HTTP POST to Entra with canned answers, in order. Returns the
    list of form bodies that were sent."""
    answers = iter(responses)
    sent: list[dict] = []

    def post(_url, data=None, **_kwargs):
        sent.append(data)
        answer = next(answers)
        if isinstance(answer, Exception):
            raise answer
        return httpx.Response(200, json=answer)

    monkeypatch.setattr(delegated_auth.httpx, "post", post)
    return sent


# -- the saved sign-in -------------------------------------------------------


def test_a_fresh_saved_token_is_used_without_calling_entra(auth, cache, monkeypatch):
    write_cache(cache, expires_at=time.time() + 3600)
    sent = answer_with(monkeypatch)

    assert auth.get_access_token() == "old-access"
    assert sent == []


def test_an_expired_token_is_refreshed_and_the_new_refresh_token_is_kept(
    auth, cache, monkeypatch
):
    write_cache(cache)
    answer_with(
        monkeypatch,
        {
            "access_token": "new-access",
            "refresh_token": "new-refresh",
            "expires_in": 3600,
        },
    )

    assert auth.get_access_token() == "new-access"
    saved = json.loads(cache.read_text())
    assert saved["refresh_token"] == "new-refresh"
    assert saved["username"] == "admin@example.com"


def test_a_refresh_that_omits_the_refresh_token_keeps_the_old_one(
    auth, cache, monkeypatch
):
    write_cache(cache)
    answer_with(monkeypatch, {"access_token": "new-access", "expires_in": 3600})

    auth.get_access_token()

    assert json.loads(cache.read_text())["refresh_token"] == "old-refresh"


def test_a_rejected_refresh_asks_for_a_new_login(auth, cache, monkeypatch):
    write_cache(cache)
    answer_with(
        monkeypatch,
        {"error": "invalid_grant", "error_description": "AADSTS70043: expired."},
    )

    with pytest.raises(DelegatedLoginRequired, match="--login"):
        auth.get_access_token()


def test_no_saved_sign_in_asks_for_a_login(auth):
    with pytest.raises(DelegatedLoginRequired, match="--login"):
        auth.get_access_token()


@pytest.mark.parametrize(
    "contents",
    ["not json", "[1, 2]", "{}", '{"access_token": "x"}'],
    ids=["garbage", "wrong-type", "empty", "no-refresh-token"],
)
def test_an_unusable_cache_file_asks_for_a_login_instead_of_crashing(
    auth, cache, contents
):
    cache.write_text(contents)

    with pytest.raises(DelegatedLoginRequired):
        auth.get_access_token()


def test_a_cache_missing_its_expiry_is_refreshed_not_a_keyerror(
    auth, cache, monkeypatch
):
    cache.write_text(json.dumps({"access_token": "x", "refresh_token": "old-refresh"}))
    answer_with(monkeypatch, {"access_token": "new-access", "refresh_token": "r2"})

    assert auth.get_access_token() == "new-access"


def test_a_network_failure_is_an_auth_error_not_a_crash_or_a_login_request(
    auth, cache, monkeypatch
):
    write_cache(cache)
    answer_with(monkeypatch, httpx.ConnectError("no route"))

    with pytest.raises(DelegatedAuthError, match="could not reach") as excinfo:
        auth.get_access_token()
    assert not isinstance(excinfo.value, DelegatedLoginRequired)


# -- the file on disk --------------------------------------------------------


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX file modes")
def test_the_saved_file_is_owner_only_and_leaves_no_temp_file(auth, cache):
    auth._save({"access_token": "a", "refresh_token": "r"}, "admin")

    assert stat.S_IMODE(os.stat(cache).st_mode) == 0o600
    assert [p.name for p in cache.parent.iterdir()] == [cache.name]


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX file modes")
def test_a_stale_world_readable_temp_file_does_not_leak_the_new_token(auth, cache):
    stale = cache.with_name(cache.name + ".tmp")
    stale.write_text("old")
    stale.chmod(0o644)

    auth._save({"access_token": "a", "refresh_token": "r"}, "admin")

    assert stat.S_IMODE(os.stat(cache).st_mode) == 0o600


def test_a_response_without_tokens_is_an_auth_error(auth):
    with pytest.raises(DelegatedAuthError, match="no access or refresh token"):
        auth._save({"access_token": "a"}, "admin")


# -- the one-time device-code sign-in ----------------------------------------


def fake_id_token(claims: dict) -> str:
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    return f"header.{payload}.signature"


@pytest.fixture
def no_sleep(monkeypatch):
    monkeypatch.setattr(delegated_auth.time, "sleep", lambda seconds: None)


@pytest.mark.usefixtures("no_sleep")
def test_device_code_login_saves_the_sign_in(auth, monkeypatch):
    answer_with(
        monkeypatch,
        {"device_code": "dc", "message": "Go to the URL and enter ABC", "interval": 1},
        {"error": "authorization_pending"},
        {
            "access_token": "a",
            "refresh_token": "r",
            "expires_in": 3600,
            "id_token": fake_id_token({"preferred_username": "admin@example.com"}),
        },
    )
    announced: list[str] = []

    username = auth.login_with_device_code(announced.append)

    assert username == "admin@example.com"
    assert announced == ["Go to the URL and enter ABC"]
    assert auth.signed_in_user() == "admin@example.com"


@pytest.mark.usefixtures("no_sleep")
def test_a_malformed_id_token_does_not_lose_a_successful_sign_in(
    auth, cache, monkeypatch
):
    answer_with(
        monkeypatch,
        {"device_code": "dc", "message": "m", "interval": 1},
        {"access_token": "a", "refresh_token": "r", "id_token": "not-a-jwt"},
    )

    assert auth.login_with_device_code(lambda message: None) == "(unknown user)"
    assert json.loads(cache.read_text())["refresh_token"] == "r"


def test_login_reports_a_refused_device_code_request(auth, monkeypatch):
    answer_with(
        monkeypatch,
        {
            "error": "invalid_client",
            "error_description": "AADSTS7000218: public client.",
        },
    )

    with pytest.raises(DelegatedAuthError, match="invalid_client"):
        auth.login_with_device_code(lambda message: None)


def test_login_reports_an_unreachable_entra(auth, monkeypatch):
    answer_with(monkeypatch, httpx.ConnectError("no route"))

    with pytest.raises(DelegatedAuthError, match="could not reach"):
        auth.login_with_device_code(lambda message: None)
