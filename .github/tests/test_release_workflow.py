import importlib.util
import json
import pathlib
import stat
import tempfile
import unittest
import zipfile
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[1]


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


guard = load("release_guard")
bundle = load("web_bundle")
COMMIT = "a" * 40
ANNOTATED = "b" * 40


def event():
    return {
        "ref": "refs/tags/v1.2.3",
        "created": True,
        "deleted": False,
        "forced": False,
        "before": "0" * 40,
        "after": COMMIT,
        "head_commit": {"id": COMMIT},
    }


def env():
    return {
        "GITHUB_EVENT_NAME": "push",
        "GITHUB_REF": "refs/tags/v1.2.3",
        "GITHUB_REF_NAME": "v1.2.3",
        "GITHUB_SHA": COMMIT,
    }


def response(data):
    return 200, json.dumps(data).encode()


class GuardTests(unittest.TestCase):
    def test_only_new_canonical_tags_are_eligible(self):
        self.assertEqual(guard.event_details(event(), env()), ("v1.2.3", COMMIT, COMMIT))
        for tag in ("v1", "v1.2", "v01.2.3", "v1.02.3", "v1.2.03", "v1.2.3-rc1"):
            value, context = event(), env()
            value["ref"] = context["GITHUB_REF"] = f"refs/tags/{tag}"
            context["GITHUB_REF_NAME"] = tag
            with self.subTest(tag=tag), self.assertRaises(guard.GuardError):
                guard.event_details(value, context)
        for field, value in (("created", False), ("forced", True), ("deleted", True), ("before", "1" * 40)):
            push = event()
            push[field] = value
            with self.subTest(field=field), self.assertRaises(guard.GuardError):
                guard.event_details(push, env())
        for kind in ("pull_request", "workflow_dispatch"):
            context = env()
            context["GITHUB_EVENT_NAME"] = kind
            with self.subTest(kind=kind), self.assertRaises(guard.GuardError):
                guard.event_details(event(), context)

    def test_annotated_and_lightweight_tags_and_moved_tag(self):
        push, context = event(), env()
        push["after"] = ANNOTATED
        for value in (ANNOTATED, COMMIT):
            context["GITHUB_SHA"] = value
            self.assertEqual(guard.event_details(push, context), ("v1.2.3", ANNOTATED, COMMIT))
        objects = [{"object": {"type": "tag", "sha": ANNOTATED}}, {"object": {"type": "commit", "sha": COMMIT}}]
        with mock.patch.object(guard, "json_request", side_effect=objects):
            guard.check_tag("example/project", "v1.2.3", ANNOTATED, COMMIT, "token")
        with mock.patch.object(guard, "json_request", return_value={"object": {"type": "commit", "sha": COMMIT}}):
            guard.check_tag("example/project", "v1.2.3", COMMIT, COMMIT, "token")
            with self.assertRaises(guard.GuardError):
                guard.check_tag("example/project", "v1.2.3", ANNOTATED, COMMIT, "token")

    def test_existing_published_or_draft_release_fails_including_later_pages(self):
        for draft in (True, False):
            pages = [response([{"tag_name": "other"}] * 100), response([{"tag_name": "v1.2.3", "draft": draft}])]
            with self.subTest(draft=draft), mock.patch.object(guard, "request", side_effect=pages):
                with self.assertRaises(guard.GuardError):
                    guard.check_releases("example/project", "v1.2.3", "token", False)
        with mock.patch.object(guard, "request", return_value=response([])):
            guard.check_releases("example/project", "v1.2.3", "token", False)
        for status in (401, 403, 404, 500):
            with mock.patch.object(guard, "request", return_value=(status, b"")):
                with self.assertRaises(guard.GuardError):
                    guard.check_releases("example/project", "v1.2.3", "token", False)

    def test_only_one_complete_draft_can_be_published(self):
        assets = [{"name": name, "state": "uploaded"} for name in sorted(bundle.FILES)]
        draft = {"tag_name": "v1.2.3", "draft": True, "assets": assets}
        with mock.patch.object(guard, "request", return_value=response([draft])):
            guard.check_releases("example/project", "v1.2.3", "token", True)
        for entries in ([], [draft, draft], [{**draft, "draft": False}], [{**draft, "assets": assets[:-1]}]):
            with mock.patch.object(guard, "request", return_value=response(entries)):
                with self.assertRaises(guard.GuardError):
                    guard.check_releases("example/project", "v1.2.3", "token", True)


class BundleTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = pathlib.Path(self.temp.name)
        self.dist = self.root / "dist"
        (self.dist / "assets").mkdir(parents=True)
        (self.dist / "index.html").write_text('<script src="/admin/assets/app.js"></script>', encoding="utf-8")
        (self.dist / "assets" / "app.js").write_text("app", encoding="utf-8")
        self.release = self.root / "release"
        bundle.pack(self.dist, self.release, COMMIT)

    def refresh_checksums(self):
        manifest_path = self.release / "manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["sha256"] = bundle.digest(self.release / bundle.ARCHIVE)
        manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
        (self.release / "SHA256SUMS").write_text(
            "".join(f"{bundle.digest(self.release / name)}  {name}\n" for name in (bundle.ARCHIVE, "manifest.json")),
            encoding="utf-8",
        )

    def test_valid_three_files_have_checksums_and_root_index(self):
        bundle.verify(self.release, COMMIT)
        self.assertEqual({path.name for path in self.release.iterdir()}, bundle.FILES)
        with zipfile.ZipFile(self.release / bundle.ARCHIVE) as archive:
            self.assertIn("index.html", archive.namelist())
            self.assertIn("assets/app.js", archive.namelist())

    def test_damage_missing_checksum_extra_zip_and_wrong_revision_fail(self):
        for damage in ("manifest", "archive", "checksum", "extra", "revision"):
            with self.subTest(damage=damage):
                with tempfile.TemporaryDirectory() as temporary:
                    copy = pathlib.Path(temporary)
                    for source in self.release.iterdir():
                        (copy / source.name).write_bytes(source.read_bytes())
                    if damage == "manifest":
                        (copy / "manifest.json").write_text("{}")
                    elif damage == "archive":
                        (copy / bundle.ARCHIVE).write_bytes(b"damaged")
                    elif damage == "checksum":
                        (copy / "SHA256SUMS").write_text("")
                    elif damage == "extra":
                        (copy / "extra.zip").write_bytes(b"extra")
                    with self.assertRaises((ValueError, OSError, zipfile.BadZipFile)):
                        bundle.verify(copy, "c" * 40 if damage == "revision" else COMMIT)

    def test_wrapped_index_traversal_and_symlink_entries_fail_even_with_new_checksums(self):
        for bad in ("wrapped", "traversal", "symlink"):
            with self.subTest(bad=bad):
                with zipfile.ZipFile(self.release / bundle.ARCHIVE, "w") as archive:
                    index = "dist/index.html" if bad == "wrapped" else "index.html"
                    archive.writestr(index, '<script src="/admin/assets/app.js"></script>')
                    archive.writestr("assets/app.js", "app")
                    if bad == "traversal":
                        archive.writestr("../escape", "bad")
                    if bad == "symlink":
                        info = zipfile.ZipInfo("link")
                        info.create_system = 3
                        info.external_attr = (stat.S_IFLNK | 0o777) << 16
                        archive.writestr(info, "target")
                self.refresh_checksums()
                with self.assertRaises(ValueError):
                    bundle.verify(self.release, COMMIT)

    def test_bad_base_path_and_missing_root_index_are_rejected_at_pack_time(self):
        for content in ("other", ""):
            (self.dist / "index.html").write_text(content)
            with self.assertRaises(ValueError):
                bundle.pack(self.dist, self.root / f"other-{len(content)}", COMMIT)


class WorkflowTests(unittest.TestCase):
    def test_workflow_is_verification_only_without_new_tag(self):
        text = (ROOT / "workflows" / "ci-release.yml").read_text(encoding="utf-8")
        build, publish = text.split("  publish:\n", 1)
        self.assertIn("branches: [main]", build)
        self.assertIn("pull_request:", build)
        self.assertIn("npm test", build)
        self.assertIn("npm run typecheck", build)
        self.assertIn("tags: ['v*']", build)
        self.assertNotIn("contents: write", build)
        self.assertEqual(text.count("contents: write"), 1)
        self.assertIn("needs: build", publish)
        self.assertIn("release-artifact-id: ${{ steps.release-artifact.outputs.artifact-id }}", build)
        self.assertIn("artifact-ids: ${{ needs.build.outputs.release-artifact-id }}", publish)
        self.assertIn("merge-multiple: true", publish)
        for condition in (
            "github.event_name == 'push'",
            "github.event.created == true",
            "github.event.forced == false",
        ):
            self.assertIn(condition, publish)
        self.assertIn("release_guard.py publish", publish)
        self.assertIn("release_guard.py draft", publish)
        self.assertIn("--verify-tag", publish)
        self.assertIn("--draft --verify-tag --latest=false", publish)
        self.assertIn("--verify-tag --draft=false --latest=true", publish)
        self.assertNotIn("--draft=false --latest=false", publish)
        self.assertNotIn("--clobber", text)
        self.assertNotIn("latest-main", text)


if __name__ == "__main__":
    unittest.main()
