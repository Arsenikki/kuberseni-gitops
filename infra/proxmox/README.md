# Proxmox hosts

Host-level config for the three PVE nodes: router (192.168.1.10), minipc (.11) and nas
(.12). These files are installed by hand (root on the host, owner or paseo-generic only);
this directory is the record. nas monitoring is in [`../nas/`](../nas/README.md).

## Hang recovery: all three hosts

[`90-hang-recovery.conf`](90-hang-recovery.conf) → `/etc/sysctl.d/90-hang-recovery.conf`,
then `sysctl --system`. A kernel panic reboots after 10s, and a soft/hard lockup or an
oops panics, so a hung host comes back by itself (VMs via `onboot=1`). minipc hung on
2026-11-02 with nothing in the log and needed a power cycle, which took out cp-02 and
worker-01. `hung_task_panic` stays 0 so slow ZFS/NFS I/O during a scrub can't reboot nas.
No host had logged a lockup, oops or RCU stall in any kept boot when this was added
(2026-12-14), so spurious reboots are not expected.

Not done yet (needs a reboot): a hardware watchdog. PVE blocks the modules by default;
`WATCHDOG_MODULE=iTCO_wdt` (router, minipc) or `sp5100_tco` (nas) in
`/etc/default/pve-ha-manager` would let the board reset a host the kernel can't.

## router: start gw without quorum

[`router/pve-quorum-fallback`](router/pve-quorum-fallback) → `/usr/local/sbin/`, and
[`router/pve-quorum-fallback.service`](router/pve-quorum-fallback.service) →
`/etc/systemd/system/`, then `systemctl daemon-reload && systemctl enable pve-quorum-fallback`.

gw (VM 101) runs on router and is the only remote-access path. `pve-guests` (start on
boot) waits about 60s for quorum and then gives up. After a power cut where minipc and nas
stay down, gw would never start. The unit runs after corosync and before `pve-guests`,
waits up to 45s for quorum, and only then runs `pvecm expected 1`; expected votes go back
to 3 when the other nodes rejoin. It replaced an `@reboot pvecm expected 1` cron line that
ran a second before corosync started, so it never had any effect (old crontab at
`/root/crontab.bak-20261214`).

The unit only helps if router powers on by itself: set "Restore on AC power loss = Power
On" in the BIOS of all three hosts.

## Host config backup: daily, from nas

[`host-config-backup.sh`](host-config-backup.sh) → `/usr/local/sbin/host-config-backup` on
nas, with [`host-config-backup.service`](host-config-backup.service) and
[`host-config-backup.timer`](host-config-backup.timer) in `/etc/systemd/system/`
(`systemctl enable --now host-config-backup.timer`).

Every day at 03:30 nas tars `/etc/pve`, network, sysctl, systemd units, cron, exports,
sanoid, sshd and similar config from itself and, over the PVE node-to-node ssh, from
router and minipc, into `/mnt/main/host-backup/<date>/<host>.tar.gz` (dataset
`main/host-backup`, mode 700, kept 30 days, about 85 KB per host). It writes
`host_config_backup_last_success_timestamp_seconds{host}` and `host_config_backup_failures`
to the node-exporter textfile directory for alerting.

Restore: `tar -xzf <host>.tar.gz -C /tmp/restore` and copy back what's needed. `/etc/pve`
is only restorable onto a fresh single node or with the cluster stopped (pmxcfs).

### etcd snapshot (manual)

`/mnt/main/host-backup/etcd/` holds manual etcd snapshots (mode 600, never pruned by the
script). The first, `etcd-20261214T0213Z.snapshot` (155 MiB, revision 102755211), was
taken before the Dec 19 to Jan 5 absence with `talosctl -n 192.168.1.41 etcd snapshot`.
Restore is the Talos disaster-recovery flow (`talosctl bootstrap --recover-from=...`).
There is no scheduled etcd snapshot yet: it needs a Talos client certificate with the
`os:etcd:backup` role somewhere, and nas holds no cluster secret on purpose.
