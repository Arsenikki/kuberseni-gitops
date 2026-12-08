# nas host monitoring

The `nas` Proxmox host (192.168.1.12) imports ZFS pool `main` (2-disk mirror) and serves
the media NFS share on 192.168.1.2. Its own mail (ZED, smartd) has nowhere to go, so pool
and disk health reach Telegram through the cluster instead:

host node-exporter :9100 → alloy-metrics (job `nas-node-exporter`, `k8s-monitoring/values.yaml`)
→ Mimir → ruler (group `nas`, `observability/prometheusrules.yaml`) → Alertmanager → Telegram.

No secret lives on the host.

## Host setup (root on nas)

Debian packages, no recommends (otherwise ipmitool/nvme-cli/jq come along):

```bash
apt-get install --no-install-recommends prometheus-node-exporter prometheus-node-exporter-collectors
```

`/etc/default/prometheus-node-exporter`:

```bash
# Listen on the host IP only, not the .2 NFS alias. The Debian 1.5.0 nfsd collector
# fails on the PVE 6.8 kernel ("unknown NFSd metric line"), so it is off.
ARGS="--web.listen-address=192.168.1.12:9100 --no-collector.nfsd"
```

`prometheus-node-exporter-collectors` enables the `smartmon` timer (SMART every 15 min, as
`smartmon_*`). Debian's node-exporter skips `/mnt` in the filesystem collector and 1.5.0
only reports pool state, so `zpool-textfile.py` adds capacity, vdev error counters, data
errors and scrub age (`zpool_*`):

```bash
install -m 755 zpool-textfile.py /usr/local/bin/zpool-textfile
install -m 644 zpool-textfile.service zpool-textfile.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now zpool-textfile.timer
systemctl restart prometheus-node-exporter
curl -s 192.168.1.12:9100/metrics | grep -E '^(zpool_|smartmon_device_smart_healthy|node_zfs_zpool_state)'
```

Scrubs and TRIM come from zfsutils' `/etc/cron.d/zfsutils-linux` (scrub on the second
Sunday of the month); `ZfsScrubOverdue` fires after 40 days without a completed scrub.

## Test an alert

`zpool_*` files are rewritten every 5 minutes, so a hand-edited value is short-lived.
To check the full path to Telegram, stop the timer, edit
`/var/lib/prometheus/node-exporter/zpool.prom` (e.g. `zpool_data_errors{pool="main"} 1`),
wait for `ZfsPoolDataErrors`, then `systemctl start zpool-textfile.service zpool-textfile.timer`.
