"""Fail-closed checks for publishing a newly created web version tag."""

import json
import os
import pathlib
import re
import subprocess
import sys
import urllib.error
import urllib.request

VERSION = re.compile(r"v(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\Z")
SHA = re.compile(r"[0-9a-f]{40}\Z")
REPOSITORY = re.compile(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\Z")


class GuardError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def event_details(event: dict, env: dict) -> tuple[str, str, str]:
    ref = env.get("GITHUB_REF", "")
    if env.get("GITHUB_EVENT_NAME") != "push" or not ref.startswith("refs/tags/"):
        raise GuardError("Publication requires a tag push")
    tag = ref.removeprefix("refs/tags/")
    if not VERSION.fullmatch(tag) or event.get("ref") != ref or env.get("GITHUB_REF_NAME") != tag:
        raise GuardError("Invalid version tag or inconsistent event ref")
    if event.get("created") is not True or event.get("deleted") is not False or event.get("forced") is not False:
        raise GuardError("Publication requires a new, non-forced tag")
    if event.get("before") != "0" * 40:
        raise GuardError("The tag existed before this push")
    after = event.get("after", "")
    head = event.get("head_commit")
    commit = head.get("id", "") if isinstance(head, dict) else ""
    if (
        not isinstance(after, str)
        or not SHA.fullmatch(after)
        or not isinstance(commit, str)
        or not SHA.fullmatch(commit)
    ):
        raise GuardError("Missing tag object or commit SHA")
    if env.get("GITHUB_SHA") not in (after, commit):
        raise GuardError("Workflow SHA does not match the tag push")
    return tag, after, commit


def request(url: str, headers: dict, method: str = "GET") -> tuple[int, bytes]:
    req = urllib.request.Request(url, headers=headers, method=method)
    opener = urllib.request.build_opener(NoRedirect())
    try:
        with opener.open(req, timeout=30) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as error:
        return error.code, b""
    except (OSError, ValueError) as error:
        raise GuardError("A remote verification request failed") from error


def json_request(url: str, headers: dict) -> dict:
    status, body = request(url, headers)
    if status != 200:
        raise GuardError(f"Remote verification returned HTTP {status}")
    try:
        data = json.loads(body)
    except (ValueError, UnicodeDecodeError) as error:
        raise GuardError("Remote verification returned invalid JSON") from error
    if not isinstance(data, dict):
        raise GuardError("Remote verification returned an invalid object")
    return data


def check_tag(repo: str, tag: str, after: str, commit: str, token: str) -> None:
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    root = f"https://api.github.com/repos/{repo}"
    ref = json_request(f"{root}/git/ref/tags/{tag}", headers)
    obj = ref.get("object")
    if not isinstance(obj, dict) or obj.get("sha") != after:
        raise GuardError("The version tag was moved or no longer exists")
    for _ in range(8):
        kind, sha = obj.get("type"), obj.get("sha")
        if kind == "commit" and sha == commit:
            return
        if kind != "tag" or not isinstance(sha, str) or not SHA.fullmatch(sha):
            break
        obj = json_request(f"{root}/git/tags/{sha}", headers).get("object")
        if not isinstance(obj, dict):
            break
    raise GuardError("The version tag does not resolve to the verified commit")


def check_releases(repo: str, tag: str, token: str, expect_draft: bool) -> None:
    headers = {
        "Accept": "application/vnd.github+json",
        "Authorization": f"Bearer {token}",
        "X-GitHub-Api-Version": "2022-11-28",
    }
    matching = []
    for page in range(1, 10001):
        status, body = request(f"https://api.github.com/repos/{repo}/releases?per_page=100&page={page}", headers)
        if status != 200:
            raise GuardError(f"Cannot list existing releases (HTTP {status})")
        try:
            releases = json.loads(body)
        except (ValueError, UnicodeDecodeError) as error:
            raise GuardError("Release listing returned invalid JSON") from error
        if not isinstance(releases, list) or not all(isinstance(release, dict) for release in releases):
            raise GuardError("Release listing returned an invalid response")
        matching.extend(release for release in releases if release.get("tag_name") == tag)
        if len(releases) < 100:
            break
    else:
        raise GuardError("Release listing exceeded its page limit")
    if not expect_draft:
        if matching:
            raise GuardError("A release or draft for this version already exists")
        return
    if len(matching) != 1 or matching[0].get("draft") is not True:
        raise GuardError("Expected one unpublished draft for this version")
    assets = matching[0].get("assets")
    if not isinstance(assets, list) or not all(isinstance(asset, dict) for asset in assets):
        raise GuardError("Draft release has invalid assets")
    names = [asset.get("name") for asset in assets if asset.get("state") == "uploaded"]
    if len(names) != len(assets) or sorted(names) != ["SHA256SUMS", "manifest.json", "web-management-dist.zip"]:
        raise GuardError("Draft release does not have exactly the expected uploaded assets")


def main() -> None:
    if len(sys.argv) != 2 or sys.argv[1] not in ("tag", "publish", "draft"):
        raise GuardError("Expected tag, publish or draft check")
    env = os.environ
    repo, token = env.get("GITHUB_REPOSITORY", ""), env.get("GH_TOKEN", "")
    if not REPOSITORY.fullmatch(repo) or not token:
        raise GuardError("Missing or invalid repository credentials")
    with pathlib.Path(env["GITHUB_EVENT_PATH"]).open(encoding="utf-8") as stream:
        event = json.load(stream)
    tag, after, commit = event_details(event, env)
    checked_out = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if checked_out != commit:
        raise GuardError("Checked-out commit does not match the tag push")
    check_tag(repo, tag, after, commit, token)
    if sys.argv[1] in ("publish", "draft"):
        check_releases(repo, tag, token, expect_draft=sys.argv[1] == "draft")
    print(f"Release checks passed for {tag}")


if __name__ == "__main__":
    try:
        main()
    except (GuardError, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        print(f"Release check failed: {error}", file=sys.stderr)
        sys.exit(1)
