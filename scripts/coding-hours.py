#!/usr/bin/env python3
"""Hours spent writing code in a year, from git commit times (the Receipts figure
on playbook.html). Usage:
  python3 scripts/coding-hours.py 2026 you@a.com you@b.com ...   (author emails)
It finds every git repo under ~ (4 levels deep), counts each commit once, and
adds the time between your commits when the gap is under an hour; a commit after
a longer gap starts a new session worth 30 minutes. Conservative by design:
the common git-hours method (2-hour gap) comes out about 25% higher.
Emails are passed in, never stored here: this repo is public."""
import os, subprocess, sys, datetime as D
year, me = int(sys.argv[1]), set(sys.argv[2:])
start = D.datetime(year, 1, 1).timestamp(); end = D.datetime(year + 1, 1, 1).timestamp()
seen, ts = set(), set()
for root, dirs, _ in os.walk(os.path.expanduser('~')):
    depth = root.count(os.sep) - os.path.expanduser('~').count(os.sep)
    dirs[:] = [d for d in dirs if d not in ('node_modules', 'Library') and not d.startswith('.') or d == '.git']
    if '.git' in dirs:
        out = subprocess.run(['git', '-C', root, 'log', '--all', '--format=%H %at %ae'], capture_output=True, text=True).stdout
        for line in out.splitlines():
            h, t, e = line.split(' ', 2)
            if h in seen: continue
            seen.add(h)
            if e in me and start <= int(t) < end: ts.add(int(t))
        dirs.remove('.git')
    if depth >= 4: dirs[:] = []
ts = sorted(ts); total = 0
for a, b in zip([None] + ts, ts):
    total += 1800 if a is None or b - a > 3600 else b - a
print(f'{year}: {len(ts)} commits, {round(total / 3600)} hours')
