"""Delegated (signed-in admin) Microsoft Graph auth, used only by `--enforce`.

Why block and unblock need a signed-in admin, and not the app-only token that
reads the catalog, is explained in `agent365.py`. The mechanics: an admin signs
in once with a device code (`python main.py --login`), the refresh token is
saved, and every later run silently trades it for a fresh access token — no
interactive sign-in, so a scheduled run still works unattended.

Plain HTTP against the two Entra OAuth endpoints (device-code grant and
refresh-token grant). Entra rotates the refresh token on every use, so the
newest one is always written back.

When the saved sign-in stops working — unused for 90 days, revoked, a password
change, or a Conditional Access sign-in-frequency policy — only a fresh
`--login` fixes it, and the run exits 2 saying so rather than failing midway.

Entra prerequisites on the app registration are in README Step 2: "Allow public
client flows" = Yes, and the *Delegated* `CopilotPackages.ReadWrite.All`
permission with admin consent.
"""

from __future__ import annotations

import base64
import json
import os
import time
from collections.abc import Callable
from pathlib import Path

import httpx

REQUEST_TIMEOUT_SECONDS = 30

SCOPE = (
    "https://graph.microsoft.com/CopilotPackages.ReadWrite.All "
    "offline_access openid profile"
)

# Refresh a little early so a token does not expire mid-request.
EXPIRY_MARGIN_SECONDS = 120


class DelegatedAuthError(Exception):
    """Sign-in or token refresh failed."""


class DelegatedLoginRequired(DelegatedAuthError):
    """No usable saved sign-in — run `python main.py --login`."""


class DelegatedAuth:
    def __init__(self, tenant_id: str, client_id: str, cache_path: Path):
        base = f"https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0"
        self._token_url = f"{base}/token"
        self._device_code_url = f"{base}/devicecode"
        self._client_id = client_id
        self._cache_path = cache_path

    # -- cache -----------------------------------------------------------------

    def _load(self) -> dict | None:
        if not self._cache_path.exists():
            return None
        try:
            data = json.loads(self._cache_path.read_text())
        except (OSError, ValueError):
            return None
        return data if isinstance(data, dict) else None

    def _save(
        self,
        token_response: dict,
        username: str | None,
        previous_refresh_token: str | None = None,
    ) -> dict:
        # Entra rotates refresh tokens — keep the newest one. A refresh response
        # that omits it leaves the old one valid, so fall back to that.
        refresh_token = token_response.get("refresh_token") or previous_refresh_token
        if not token_response.get("access_token") or not refresh_token:
            raise DelegatedAuthError(
                "Entra's response had no access or refresh token. Check the app "
                "registration allows public client flows (README Step 2, item 5)."
            )
        cached = {
            "access_token": token_response["access_token"],
            "refresh_token": refresh_token,
            "expires_at": time.time() + int(token_response.get("expires_in", 3600)),
            "username": username,
        }
        # This file is standing admin access to the Copilot catalog. Create it
        # owner-only from the start, and replace it atomically: Entra has already
        # rotated the old refresh token away, so a write cut short halfway would
        # leave no usable sign-in at all.
        temp_path = self._cache_path.with_name(self._cache_path.name + ".tmp")
        temp_path.unlink(missing_ok=True)
        fd = os.open(temp_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as handle:
            json.dump(cached, handle, indent=2)
        os.replace(temp_path, self._cache_path)
        return cached

    def signed_in_user(self) -> str | None:
        cached = self._load()
        return cached.get("username") if cached else None

    # -- sign-in ---------------------------------------------------------------

    def login_with_device_code(self, announce: Callable[[str], None] = print) -> str:
        """One-time interactive sign-in. Returns the signed-in username."""
        body = _post(
            self._device_code_url, {"client_id": self._client_id, "scope": SCOPE}
        )
        if "error" in body:
            raise DelegatedAuthError(_describe(body))
        # "To sign in, use a web browser to open ... and enter the code ..."
        announce(body["message"])

        interval = int(body.get("interval", 5))
        deadline = time.time() + int(body.get("expires_in", 900))
        while time.time() < deadline:
            time.sleep(interval)
            result = _post(
                self._token_url,
                {
                    "grant_type": "urn:ietf:params:oauth:grant-type:device_code",
                    "client_id": self._client_id,
                    "device_code": body["device_code"],
                },
            )
            error = result.get("error")
            if error == "authorization_pending":
                continue
            if error == "slow_down":
                interval += 5
                continue
            if error:
                raise DelegatedAuthError(_describe(result))
            username = _username_from_id_token(result.get("id_token"))
            self._save(result, username)
            return username or "(unknown user)"
        raise DelegatedAuthError(
            "The sign-in code expired before it was used — run --login again."
        )

    # -- use -------------------------------------------------------------------

    def get_access_token(self) -> str:
        """A valid delegated access token, refreshing silently when needed."""
        cached = self._load()
        if not cached or not cached.get("refresh_token"):
            raise DelegatedLoginRequired(
                "No usable saved admin sign-in. Run `python main.py --login` once, "
                "as an account that can block agents in Agent 365."
            )
        expires_at = cached.get("expires_at")
        if (
            cached.get("access_token")
            and isinstance(expires_at, int | float)
            and expires_at - EXPIRY_MARGIN_SECONDS > time.time()
        ):
            return cached["access_token"]

        body = _post(
            self._token_url,
            {
                "grant_type": "refresh_token",
                "client_id": self._client_id,
                "refresh_token": cached["refresh_token"],
                "scope": SCOPE,
            },
        )
        if "error" in body:
            raise DelegatedLoginRequired(
                f"The saved admin sign-in no longer works ({_describe(body)}). "
                "Run `python main.py --login` again."
            )
        return self._save(body, cached.get("username"), cached["refresh_token"])[
            "access_token"
        ]


def _post(url: str, data: dict) -> dict:
    """POST a form to an Entra endpoint and return its JSON body. A network
    failure is a DelegatedAuthError, so the CLI reports it as "could not start"
    instead of crashing."""
    try:
        response = httpx.post(url, data=data, timeout=REQUEST_TIMEOUT_SECONDS)
    except httpx.RequestError as exc:
        raise DelegatedAuthError(f"could not reach Microsoft Entra: {exc}") from exc
    return _json(response)


def _json(response: httpx.Response) -> dict:
    try:
        body = response.json()
    except ValueError:
        raise DelegatedAuthError(
            f"Entra returned HTTP {response.status_code} with no JSON body."
        ) from None
    return body if isinstance(body, dict) else {}


def _describe(body: dict) -> str:
    # Entra's error_description is multi-line (trace id, timestamp); the first
    # line is the part a person needs.
    detail = (body.get("error_description") or "").splitlines()
    first = detail[0].split(" Trace ID:")[0].strip() if detail else ""
    return (
        f"{body.get('error', 'error')}: {first}"
        if first
        else body.get("error", "error")
    )


def _username_from_id_token(id_token: str | None) -> str | None:
    # For display only — the id token is not used for authorization, so there
    # is nothing to gain from verifying its signature here.
    if not id_token:
        return None
    try:
        payload = id_token.split(".")[1]
        payload += "=" * (-len(payload) % 4)
        claims = json.loads(base64.urlsafe_b64decode(payload))
    except (IndexError, ValueError):
        return None
    if not isinstance(claims, dict):
        return None
    return claims.get("preferred_username") or claims.get("name")
