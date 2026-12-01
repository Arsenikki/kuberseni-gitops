# k8s-monitoring

Grafana Kubernetes Monitoring v4 (`Alloy` collectors) configuration in [`values.yaml`](./values.yaml).

## `alloy-metrics` memberlist `i/o timeout` logs

Occasional `Push/Pull with k8s-monitoring-alloy-metrics-<pod> failed: i/o timeout` errors (`service=cluster subsystem=memberlist`) are **harmless and transient**, not a network-policy or clustering misconfiguration.

Live investigation (2026-12-01) established:

- **Rare and correlated with node pressure:** 7-day Loki logs (`{namespace="monitoring", container="alloy"} |= "memberlist"`) showed 16 lines across 3 isolated events (`2026-11-25T17:14Z`, `2026-11-29T18:42Z`, and a ~5-minute blip at `2026-11-30T00:45Z..00:50Z` during `worker-02` memory pressure down to 13.4% available and Exit Code 137 pod restarts on `worker-02`).
- **Clean network path:** Alloy clustering (`ckit`/memberlist) communicates over TCP/HTTP2 on port `12345` (`--server.http.listen-addr=0.0.0.0:12345`, `--cluster.join-addresses=k8s-monitoring-alloy-metrics-cluster`). No `NetworkPolicy` or `CiliumNetworkPolicy` selects `k8s-monitoring-alloy-metrics`, and 48h `hubble observe` traces on both `worker-01` and `worker-02` showed 0 `DROPPED` packets with `FORWARDED` bidirectional `TCP:12345` traffic.
- **No scraping impact:** 7-day Mimir `up` counts by `job` matched expected target counts with 0 anomalies (no duplicate scrapes or gaps). Both pods reported 2 participant peers, `cluster_node_gossip_health_score=0`, and `cluster_ready_for_traffic=1` on `/api/v0/web/peers` and `/metrics`.

### Persistent-failure alerting

To ensure persistent cluster degradation is never silent, `alloy-metrics` cluster health metrics are scraped and alerted on in `cluster/apps/monitoring/observability/`:

- [`servicemonitors.yaml`](../observability/servicemonitors.yaml): `k8s-monitoring-alloy-metrics` ServiceMonitor (port `http-metrics`, 60s interval, narrow `metricRelabelings` keep-list for cluster health + `up`).
- [`prometheusrules.yaml`](../observability/prometheusrules.yaml): `AlloyMetricsClusterUnhealthy` (`cluster_node_gossip_health_score > 0` for 10m), `AlloyMetricsClusterSplit` (`cluster_node_peers` participants below running `up == 1` pods for 10m), and `ScrapeJobMissing` for `job="k8s-monitoring-alloy-metrics"`.
