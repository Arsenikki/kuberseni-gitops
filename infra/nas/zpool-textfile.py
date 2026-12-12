#!/usr/bin/python3
"""Write ZFS pool metrics for the node-exporter textfile collector.

node-exporter 1.5 (Debian 12) reports pool state but not capacity, vdev error
counters or scrub age, and Debian's build skips /mnt in the filesystem collector.
Installed on the nas host as /usr/local/bin/zpool-textfile, run by
zpool-textfile.timer; output goes to /var/lib/prometheus/node-exporter/zpool.prom.
"""
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime

OUT = "/var/lib/prometheus/node-exporter/zpool.prom"
ENV = dict(os.environ, LC_ALL="C", TZ="UTC")


def run(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True, env=ENV).stdout


def esc(v):
    return v.replace("\\", "\\\\").replace('"', '\\"')


def main():
    lines = [
        "# HELP zpool_size_bytes Pool size.",
        "# TYPE zpool_size_bytes gauge",
        "# HELP zpool_allocated_bytes Pool allocated space.",
        "# TYPE zpool_allocated_bytes gauge",
        "# HELP zpool_free_bytes Pool free space.",
        "# TYPE zpool_free_bytes gauge",
        "# HELP zpool_vdev_errors Error counters per vdev as shown by zpool status (reset by zpool clear).",
        "# TYPE zpool_vdev_errors gauge",
        "# HELP zpool_data_errors 1 if zpool status reports data errors.",
        "# TYPE zpool_data_errors gauge",
        "# HELP zpool_scrub_in_progress 1 while a scrub is running.",
        "# TYPE zpool_scrub_in_progress gauge",
        "# HELP zpool_scrub_last_completed_timestamp_seconds End time of the last completed scrub.",
        "# TYPE zpool_scrub_last_completed_timestamp_seconds gauge",
        "# HELP zpool_scrub_last_errors Errors found by the last completed scrub.",
        "# TYPE zpool_scrub_last_errors gauge",
    ]
    # Never touch boot-pool or other foreign pools: only imported pools are listed.
    for row in run("zpool", "list", "-Hp", "-o", "name,size,alloc,free").splitlines():
        name, size, alloc, free = row.split("\t")
        p = f'pool="{esc(name)}"'
        lines += [
            f"zpool_size_bytes{{{p}}} {size}",
            f"zpool_allocated_bytes{{{p}}} {alloc}",
            f"zpool_free_bytes{{{p}}} {free}",
        ]
        status = run("zpool", "status", "-p", name)
        in_config = False
        for sl in status.splitlines():
            s = sl.strip()
            if s.startswith("NAME") and "CKSUM" in s:
                in_config = True
                continue
            if in_config:
                if not s:
                    in_config = False
                    continue
                cols = s.split()
                if len(cols) >= 5 and all(c.isdigit() for c in cols[2:5]):
                    v = f'{p},vdev="{esc(cols[0])}"'
                    for kind, val in zip(("read", "write", "checksum"), cols[2:5]):
                        lines.append(f'zpool_vdev_errors{{{v},type="{kind}"}} {val}')
        m = re.search(r"^errors: (.*)$", status, re.M)
        lines.append(f"zpool_data_errors{{{p}}} {0 if m and m.group(1).startswith('No known data errors') else 1}")
        lines.append(f"zpool_scrub_in_progress{{{p}}} {1 if 'scrub in progress' in status else 0}")
        m = re.search(r"scrub repaired \S+ in .*? with (\d+) errors on (.+)$", status, re.M)
        if m:
            ts = datetime.strptime(m.group(2).strip(), "%a %b %d %H:%M:%S %Y")
            lines.append(f"zpool_scrub_last_errors{{{p}}} {m.group(1)}")
            lines.append(f"zpool_scrub_last_completed_timestamp_seconds{{{p}}} {int(ts.timestamp())}")
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(OUT), prefix=".zpool.")
    with os.fdopen(fd, "w") as f:
        f.write("\n".join(lines) + "\n")
    os.chmod(tmp, 0o644)
    os.replace(tmp, OUT)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # leave the old file; zpool_textfile_mtime ages out and alerts
        print(f"zpool-textfile: {e}", file=sys.stderr)
        sys.exit(1)
