#!/bin/sh
# Daily copy of the Proxmox hosts' own configuration to pool `main` on nas.
# Runs on nas (host-config-backup.timer). Nothing else backed these up: /etc/pve only
# exists as the 3-node cluster copy, and each host's network, sysctl, systemd, cron
# and export config existed nowhere else.
#
# Output: /mnt/main/host-backup/<date>/<host>.tar.gz, kept 30 days. Writes
# host_config_backup_* metrics to the node-exporter textfile directory, so a
# failing or stale backup alerts (nas group in observability/prometheusrules.yaml).
set -u

DEST_ROOT=/mnt/main/host-backup
KEEP_DAYS=30
TEXTFILE=/var/lib/prometheus/node-exporter/host-config-backup.prom
# Paths that exist are archived; missing ones are skipped. Not usr/local/bin: it
# holds the ~560 MB of Teleport binaries on every host.
PATHS="etc/pve etc/network etc/hosts etc/hostname etc/resolv.conf etc/fstab
etc/sysctl.d etc/modprobe.d etc/modules-load.d etc/default etc/systemd/system
etc/udev/rules.d etc/apt/sources.list etc/apt/sources.list.d etc/ssh/sshd_config
etc/ssh/sshd_config.d etc/exports etc/sanoid etc/zfs/zpool.cache etc/kernel/cmdline
etc/cron.d etc/cron.daily var/spool/cron/crontabs usr/local/sbin
root/.ssh/config etc/smartd.conf etc/postfix/main.cf"

# The ssh options pvecm itself uses for node-to-node ssh (per-node known_hosts).
remote() {
  ssh -o BatchMode=yes -o ConnectTimeout=15 \
    -o UserKnownHostsFile="/etc/pve/nodes/$1/ssh_known_hosts" \
    -o GlobalKnownHostsFile=none -o HostKeyAlias="$1" "root@$2" "$3"
}

# PATHS spans lines; echo joins it into one word list for the remote shell.
# shellcheck disable=SC2086,SC2116
archive_cmd="cd / && tar -czf - --ignore-failed-read \$(for p in $(echo $PATHS); do [ -e \"\$p\" ] && echo \"\$p\"; done) 2>/dev/null"

day=$(date +%F)
dest="$DEST_ROOT/$day"
mkdir -p "$dest"
chmod 700 "$DEST_ROOT"

ok=0
fail=0
metrics=""
for target in nas:local router:192.168.1.10 minipc:192.168.1.11; do
  host=${target%%:*}
  addr=${target#*:}
  out="$dest/$host.tar.gz"
  if [ "$addr" = local ]; then
    sh -c "$archive_cmd" > "$out.tmp"
  else
    remote "$host" "$addr" "$archive_cmd" > "$out.tmp"
  fi
  # A valid, non-trivial archive counts as success (tar exits 1 on files that
  # changed while being read, e.g. /etc/pve).
  if gzip -t "$out.tmp" 2>/dev/null && [ "$(stat -c %s "$out.tmp")" -gt 10000 ]; then
    mv "$out.tmp" "$out"
    ok=$((ok + 1))
    metrics="${metrics}host_config_backup_last_success_timestamp_seconds{host=\"$host\"} $(date +%s)
"
  else
    rm -f "$out.tmp"
    fail=$((fail + 1))
    logger -t host-config-backup "backup of $host failed"
  fi
done

# Only the dated run folders; etcd/ (manual snapshots) is kept.
find "$DEST_ROOT" -mindepth 1 -maxdepth 1 -type d -name "20[0-9][0-9]-[0-9][0-9]-[0-9][0-9]" \
  -mtime +"$KEEP_DAYS" -exec rm -rf {} +

# Keep the previous success timestamp for a host whose backup failed this run.
if [ -f "$TEXTFILE" ]; then
  for host in nas router minipc; do
    case "$metrics" in *"host=\"$host\""*) ;; *)
      prev=$(grep "host_config_backup_last_success_timestamp_seconds{host=\"$host\"}" "$TEXTFILE" || true)
      [ -n "$prev" ] && metrics="$metrics$prev
" ;;
    esac
  done
fi
{
  echo "# HELP host_config_backup_last_success_timestamp_seconds Last successful host config backup."
  echo "# TYPE host_config_backup_last_success_timestamp_seconds gauge"
  printf "%s" "$metrics"
  echo "# HELP host_config_backup_failures Hosts whose config backup failed in the last run."
  echo "# TYPE host_config_backup_failures gauge"
  echo "host_config_backup_failures $fail"
} > "$TEXTFILE.tmp" && mv "$TEXTFILE.tmp" "$TEXTFILE"

echo "host-config-backup: $ok ok, $fail failed -> $dest"
[ "$fail" -eq 0 ]
