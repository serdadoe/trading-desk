"""Run from the dashboard folder: py -m unittest discover scripts"""
import tempfile, unittest
from pathlib import Path

from publish import run, upload

class Publish(unittest.TestCase):
    def test_the_branch_holds_one_commit_with_only_the_latest_site(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
            root, remote = Path(folder) / "site", Path(folder) / "remote"
            (root / "dist").mkdir(parents=True)
            run("git", "init", "--bare", str(remote), cwd=folder)
            run("git", "init", cwd=root)
            for key, value in (("user.name", "test"), ("user.email", "test@localhost"), ("remote.origin.url", str(remote))):
                run("git", "config", key, value, cwd=root)
            (root / "private.txt").write_text("stays here")
            (root / "dist" / "old.txt").write_text("first hour")
            upload(root)
            (root / "dist" / "old.txt").unlink()
            (root / "dist" / ".nojekyll").write_text("")
            (root / "dist" / "new.txt").write_text("second hour")
            upload(root)
            self.assertEqual(run("git", "ls-tree", "-r", "--name-only", "gh-pages", cwd=remote).split(), [".nojekyll", "new.txt"])
            self.assertEqual(run("git", "rev-list", "--count", "--all", cwd=remote), "1")
            self.assertEqual(run("git", "status", "--short", cwd=root), "?? dist/\n?? private.txt")  # the checked-out branch is untouched

if __name__ == "__main__":
    unittest.main()
