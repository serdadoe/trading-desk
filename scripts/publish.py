"""Put the site online with fresh data. Windows runs this every hour, see README.md.

The finished site is one commit on the gh-pages branch, replaced each time, so old hours do not pile up."""
import os, shutil, subprocess, time, traceback
import export

ROOT, LOG = export.DASHBOARD, export.DASHBOARD / "publish.log"
QUIET = {"GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"}  # fail instead of waiting for someone to sign in

def run(*command, cwd=ROOT, **env):
    done = subprocess.run([shutil.which(command[0]), *command[1:]], cwd=cwd, env=os.environ | QUIET | env, capture_output=True, text=True,
                          encoding="utf-8", errors="replace", timeout=300, creationflags=subprocess.CREATE_NO_WINDOW)
    if done.returncode:
        raise RuntimeError(f"{' '.join(command[:2])} failed:\n{(done.stderr or done.stdout).strip()[-1000:]}")
    return done.stdout.strip()

def upload(root):
    """Send the dist folder, and nothing else, to gh-pages without touching the branch that is checked out."""
    dist, git = root / "dist", root / ".git"
    site = {"GIT_DIR": str(git), "GIT_WORK_TREE": str(dist), "GIT_INDEX_FILE": str(git / "site-index")}
    run("git", "add", "--all", ".", cwd=dist, **site)
    tree = run("git", "write-tree", cwd=dist, **site)
    commit = run("git", "commit-tree", tree, "-m", "The site with its latest data", cwd=root)
    run("git", "push", "--force", "origin", f"{commit}:refs/heads/gh-pages", cwd=root)
    run("git", "gc", "--auto", "--quiet", cwd=root)

def main():
    try:
        export.main()
        run("npm", "run", "build")
        upload(ROOT)
        result = "ok"
    except Exception:
        result = "FAILED\n" + traceback.format_exc()
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {result}\n")
    return result == "ok"

if __name__ == "__main__":
    raise SystemExit(0 if main() else 1)
