# End-to-end router test in four VMs:
#   isp    - "the internet": a PPPoE access concentrator (CHAP) on vlan 1, a web server,
#            a headscale control server (Tailscale stand-in), and 203.0.113.0/24 on vlan 3
#   router - modules/router.nix with PPPoE on eth1 (vlan 1) and the LAN on eth2 (vlan 2)
#   client - a LAN host on DHCP, running a web server that's port-forwarded from the WAN
#   iotclient - a host on the tagged IoT VLAN (20) of the same LAN segment (vlan 2), like
#            a Wi-Fi device on the AP's IoT SSID
#   (client and iotclient also run Avahi and publish a service each, for the mDNS reflector)
#   remote - a tailnet device out on the internet (vlan 3), using the router as subnet
#            router and exit node
# Run: nix build .#checks.x86_64-linux.router -L
{ self }:
{ lib, pkgs, ... }:
let
  qemu-common = pkgs.callPackage "${pkgs.path}/nixos/lib/qemu-common.nix" { };
  # TLS for headscale; tailscale clients insist on https.
  tls = pkgs.runCommand "headscale-tls" { nativeBuildInputs = [ pkgs.openssl ]; } ''
    mkdir $out
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 \
      -subj /CN=headscale -addext subjectAltName=DNS:headscale \
      -keyout $out/key.pem -out $out/cert.pem
  '';
  # An mDNS responder on one interface only (not QEMU's user-mode eth0), publishing
  # its host name and one service.
  avahiPublishing = iface: name: type: port: {
    enable = true;
    allowInterfaces = [ iface ];
    ipv6 = false;
    publish = {
      enable = true;
      addresses = true;
      userServices = true;
      workstation = false;
    };
    extraServiceFiles.test = ''
      <?xml version="1.0" standalone='no'?>
      <!DOCTYPE service-group SYSTEM "avahi-service.dtd">
      <service-group>
        <name>${name}</name>
        <service>
          <type>${type}</type>
          <port>${toString port}</port>
        </service>
      </service-group>
    '';
  };
  webServer = port: text: {
    wantedBy = [ "multi-user.target" ];
    script = "exec ${pkgs.python3}/bin/python3 -m http.server ${toString port} --directory ${pkgs.writeTextDir "index.html" text}";
  };
in
{
  name = "router";

  nodes = {
    isp = {
      virtualisation.vlans = [
        1
        3
      ];
      networking.firewall.enable = false;
      # Otherwise dhcpcd adds a default route via QEMU's user-mode eth0.
      networking.useDHCP = false;
      networking.interfaces.eth1.ipv4.addresses = lib.mkForce [ ];
      networking.interfaces.eth2.ipv4.addresses = lib.mkForce [
        {
          address = "203.0.113.1";
          prefixLength = 24;
        }
      ];
      boot.kernel.sysctl."net.ipv4.ip_forward" = 1;

      services.headscale = {
        enable = true;
        port = 8080;
        settings = {
          server_url = "https://headscale";
          prefixes = {
            v4 = "100.64.0.0/10";
            v6 = "fd7a:115c:a1e0::/48";
          };
          dns = {
            base_domain = "tailnet";
            override_local_dns = false;
          };
          derp = {
            urls = [ ];
            server = {
              enabled = true;
              region_id = 999;
              stun_listen_addr = "0.0.0.0:3478";
            };
          };
        };
      };
      services.nginx = {
        enable = true;
        virtualHosts.headscale = {
          onlySSL = true;
          sslCertificate = "${tls}/cert.pem";
          sslCertificateKey = "${tls}/key.pem";
          locations."/" = {
            proxyPass = "http://127.0.0.1:8080";
            proxyWebsockets = true;
          };
        };
      };

      environment.etc = {
        "ppp/pppoe-server-options".text = ''
          plugin pppoe.so
          require-chap
          lcp-echo-interval 10
          lcp-echo-failure 2
          nobsdcomp
          noccp
          novj
        '';
        "ppp/chap-secrets".text = ''
          "testuser" * "testpass" *
        '';
      };
      systemd.services.pppoe-server = {
        wantedBy = [ "multi-user.target" ];
        after = [ "network.target" ];
        path = [
          (pkgs.rp-pppoe or pkgs.rpPPPoE)
          pkgs.ppp
        ];
        script = ''
          exec pppoe-server -F -O /etc/ppp/pppoe-server-options -q "$(command -v pppd)" \
            -I eth1 -L 192.0.2.1 -R 192.0.2.2
        '';
      };
      systemd.services.web = webServer 80 "internet";
      # The ISP's resolver: the router's Unbound forwards to it.
      services.dnsmasq = {
        enable = true;
        resolveLocalQueries = false;
        settings = {
          # Naming the interface also turns off dnsmasq's default local-service mode,
          # which ignores the router: a PPP peer isn't on a directly connected subnet.
          interface = "ppp0";
          bind-dynamic = true;
          no-resolv = true;
          address = "/internet.test/192.0.2.1";
        };
      };
      environment.systemPackages = [
        pkgs.curl
        pkgs.dnsutils
        pkgs.headscale
        pkgs.jq
        pkgs.netcat
        pkgs.tcpdump
      ];
    };

    router =
      { nodes, ... }:
      {
        imports = [ self.nixosModules.router ];
        virtualisation.vlans = [
          1
          2
        ];
        networking.interfaces.eth1.ipv4.addresses = lib.mkForce [ ];
        networking.interfaces.eth2.ipv4.addresses = lib.mkForce [ ];
        services.openssh.enable = true;
        # The fake ISP's resolver doesn't do DNSSEC, and Unbound answers the reserved
        # .test TLD (RFC 6761) itself unless told not to.
        services.unbound.settings.server = {
          domain-insecure = [ "test" ];
          local-zone = [ "test. nodefault" ];
        };
        networking.hosts."192.0.2.1" = [ "headscale" ];
        security.pki.certificateFiles = [ "${tls}/cert.pem" ];

        environment.etc."pppoe-options" = {
          mode = "0400";
          text = ''
            user "testuser"
            password "testpass"
          '';
        };

        homelab.router = {
          enable = true;
          wan = {
            interface = "eth1";
            type = "pppoe";
            pppoe.optionsFile = "/etc/pppoe-options";
          };
          lan = {
            interfaces = [ "eth2" ];
            subnet = "192.168.1.0/24";
            address = "192.168.1.1";
          };
          dhcp = {
            pool = "192.168.1.100 - 192.168.1.199";
            dnsServers = [ "192.0.2.1" ];
            advertiseRouterDns = true;
            reservations = [
              {
                hostname = "client";
                # The MAC QEMU gives the client's NIC on vlan 2.
                mac = qemu-common.qemuNicMac 2 nodes.client.virtualisation.test.nodeNumber;
                ip = "192.168.1.50";
              }
              {
                hostname = "custom-dns";
                mac = "02:00:00:00:00:99";
                ip = "192.168.1.99";
                dnsServers = [ "192.0.2.53" ];
              }
            ];
          };
          iot = {
            enable = true;
            vlanId = 20;
            subnet = "192.168.20.0/24";
            address = "192.168.20.1";
            pool = "192.168.20.200 - 192.168.20.249";
            reservations = [
              {
                hostname = "lava";
                # The VLAN device inherits the MAC of iotclient's NIC on vlan 2.
                mac = qemu-common.qemuNicMac 2 nodes.iotclient.virtualisation.test.nodeNumber;
                ip = "192.168.20.165";
              }
            ];
          };
          mdnsReflector.enable = true;
          localDns = {
            domain = "lab.test";
            wildcard = "192.168.1.222";
            hosts."nas.lab.test" = "192.168.1.12";
          };
          portForwards = [
            {
              proto = "tcp";
              port = 80;
              to = "192.168.1.50";
              toPort = 8080;
              description = "client web server";
            }
          ];
          tailscale = {
            enable = true;
            # Written by the test script once headscale has issued a key.
            authKeyFile = "/run/ts-authkey";
            loginServer = "https://headscale";
          };
        };
        environment.systemPackages = [
          pkgs.jq
          pkgs.netcat
          pkgs.tcpdump
        ];
      };

    client = {
      virtualisation.vlans = [ 2 ];
      networking.firewall.enable = false;
      networking.useDHCP = false;
      networking.interfaces.eth1 = {
        ipv4.addresses = lib.mkForce [ ];
        useDHCP = true;
      };
      systemd.services.web = webServer 8080 "lan";
      # A LAN device for IoT to discover (a HomeKit hub, say).
      services.avahi = avahiPublishing "eth1" "lan-hub" "_hap._tcp" 8080;
      environment.systemPackages = [
        pkgs.avahi
        pkgs.curl
        pkgs.dnsutils
        pkgs.netcat
      ];
    };

    iotclient = {
      virtualisation.vlans = [ 2 ];
      networking.firewall.enable = false;
      networking.useDHCP = false;
      networking.interfaces.eth1.ipv4.addresses = lib.mkForce [ ];
      networking.vlans.iot = {
        id = 20;
        interface = "eth1";
      };
      networking.interfaces.iot.useDHCP = true;
      systemd.services.web = webServer 8080 "iot";
      # An IoT device for the LAN to discover (the printer).
      services.avahi = avahiPublishing "iot" "lava-printer" "_ipp._tcp" 631;
      environment.systemPackages = [
        pkgs.avahi
        pkgs.curl
        pkgs.dnsutils
        pkgs.netcat
      ];
    };

    remote = {
      virtualisation.vlans = [ 3 ];
      networking.firewall.enable = false;
      networking.useDHCP = false;
      networking.interfaces.eth1.ipv4.addresses = lib.mkForce [
        {
          address = "203.0.113.2";
          prefixLength = 24;
        }
      ];
      networking.defaultGateway = {
        address = "203.0.113.1";
        interface = "eth1";
      };
      networking.hosts."203.0.113.1" = [ "headscale" ];
      security.pki.certificateFiles = [ "${tls}/cert.pem" ];
      services.tailscale.enable = true;
      environment.systemPackages = [ pkgs.curl ];
    };
  };

  testScript = ''
    start_all()

    with subtest("PPPoE session comes up with CHAP"):
        router.wait_for_unit("pppd-wan.service")
        router.wait_until_succeeds("ip -4 addr show ppp0 | grep -q 'inet 192.0.2.2'", timeout=120)

    with subtest("LAN client gets its reserved address and the router as gateway"):
        client.wait_until_succeeds("ip -4 addr show eth1 | grep -q 'inet 192.168.1.50/24'", timeout=120)
        client.succeed("ip route show default | grep -q 'via 192.168.1.1'")
        router.succeed(
            "jq -e '.Dhcp4.subnet4[0].reservations[] | select(.hostname == \"custom-dns\")"
            " | .\"option-data\" == [{\"name\": \"domain-name-servers\", \"data\": \"192.0.2.53\"}]'"
            " /etc/kea/dhcp4-server.conf >/dev/null"
        )
        router.succeed(
            "jq -e '.Dhcp4.subnet4[0].reservations[] | select(.hostname == \"client\")"
            " | has(\"option-data\") | not' /etc/kea/dhcp4-server.conf >/dev/null"
        )
        # advertiseRouterDns: the subnet hands out the router as DNS.
        router.succeed(
            "jq -e '.Dhcp4.subnet4[0].\"option-data\"[] | select(.name == \"domain-name-servers\")"
            " | .data == \"192.168.1.1\"' /etc/kea/dhcp4-server.conf >/dev/null"
        )

    with subtest("LAN reaches the internet through NAT"):
        isp.wait_for_open_port(80)
        client.wait_until_succeeds("curl -fsS --max-time 5 http://192.0.2.1/ | grep internet >/dev/null", timeout=60)
        # The ISP only sees the router's WAN address.
        isp.succeed("journalctl -u web | grep -q '192.0.2.2 - -'")

    with subtest("Port forward from WAN reaches the LAN host"):
        client.wait_for_open_port(8080)
        isp.succeed("curl -fsS --max-time 5 http://192.0.2.2/ | grep lan >/dev/null")

    with subtest("WAN can't reach the router or the LAN directly"):
        isp.fail("nc -z -w 3 192.0.2.2 22")
        isp.succeed("ip route add 192.168.1.0/24 dev ppp0")
        isp.fail("curl -fsS --max-time 5 http://192.168.1.50:8080/")
        isp.fail("nc -z -w 3 192.168.1.1 22")
        # WAN drops are counted, not logged (internet scan noise); forward drops are logged.
        router.succeed("nft list counter inet filter wan_drops | grep -Eq 'packets [1-9]'")
        router.succeed("journalctl -k | grep -q 'nft-drop-forward: '")

    with subtest("LAN can manage the router and scrape Kea"):
        client.succeed("nc -z -w 3 192.168.1.1 22")
        # Nothing listens for LLMNR on the router (systemd-resolved is off); the only
        # mDNS listener is Avahi, the reflector.
        router.fail("ss -H -tulpn | grep -E ':5355 '")
        router.wait_for_unit("avahi-daemon.service")
        router.fail("ss -H -tulpn | grep ':5353 ' | grep -v avahi-daemon")
        router.wait_for_open_port(9547)
        client.succeed("curl -fsS --max-time 5 http://192.168.1.1:9547/metrics | grep '^kea_dhcp4' >/dev/null")

    with subtest("The router forwards DNS for the LAN, not for the WAN"):
        router.wait_for_unit("unbound.service")
        client.wait_until_succeeds("dig +short +time=2 +tries=1 @192.168.1.1 internet.test | grep -q 192.0.2.1", timeout=60)
        isp.fail("dig +time=2 +tries=1 @192.0.2.2 internet.test")

    with subtest("The router answers localDns itself: wildcard plus specific hosts"):
        client.succeed("dig +short +time=2 +tries=1 @192.168.1.1 anything.lab.test | grep -qx 192.168.1.222")
        client.succeed("dig +short +time=2 +tries=1 @192.168.1.1 deep.name.lab.test | grep -qx 192.168.1.222")
        client.succeed("dig +short +time=2 +tries=1 @192.168.1.1 nas.lab.test | grep -qx 192.168.1.12")
        # Names outside the domain are still forwarded upstream.
        client.succeed("dig +short +time=2 +tries=1 @192.168.1.1 internet.test | grep -q 192.0.2.1")

    with subtest("IoT: a client on VLAN 20 gets its reservation, the router as gateway and DNS"):
        iotclient.wait_until_succeeds("ip -4 addr show iot | grep -q 'inet 192.168.20.165/24'", timeout=120)
        iotclient.succeed("ip route show default | grep -q 'via 192.168.20.1'")
        iotclient.wait_until_succeeds("grep -q '^nameserver 192.168.20.1' /etc/resolv.conf", timeout=30)
        router.succeed(
            "jq -e '.Dhcp4.subnet4[] | select(.id == 20) | .\"option-data\"[] | select(.name == \"domain-name-servers\")"
            " | .data == \"192.168.20.1\"' /etc/kea/dhcp4-server.conf >/dev/null"
        )
        # Kea also listens on br-lan, which sees the tagged frames too: it must answer
        # the IoT client only on its VLAN, never with a LAN lease.
        iot_mac = iotclient.succeed("cat /sys/class/net/iot/address").strip()
        router.succeed(f"grep -i '{iot_mac}' /var/lib/kea/dhcp4.leases | grep -q '^192.168.20.165,'")
        router.fail(f"grep -i '{iot_mac}' /var/lib/kea/dhcp4.leases | grep -q '^192.168.1.'")

    with subtest("IoT: resolves through 192.168.20.1, localDns included"):
        iotclient.succeed("dig +short +time=2 +tries=1 @192.168.20.1 internet.test | grep -q 192.0.2.1")
        iotclient.succeed("dig +short +time=2 +tries=1 @192.168.20.1 nas.lab.test | grep -qx 192.168.1.12")

    with subtest("IoT reaches the internet through NAT"):
        iotclient.succeed("curl -fsS --max-time 5 http://192.0.2.1/ | grep internet >/dev/null")
        # A 404, but logged with the source the internet sees.
        iotclient.succeed("curl -sS --max-time 5 -o /dev/null http://192.0.2.1/iot-check")
        isp.succeed("journalctl -u web | grep -q '192.0.2.2 - - .*GET /iot-check'")

    with subtest("IoT can't open connections into the LAN; the LAN can reach IoT"):
        iotclient.wait_for_open_port(8080)
        client.succeed("curl -fsS --max-time 5 http://192.168.20.165:8080/ | grep iot >/dev/null")
        # The LAN host's own address reaches the IoT device (no NAT between zones).
        iotclient.succeed("journalctl -u web | grep -q '192.168.1.50 - -'")
        iotclient.fail("nc -z -w 3 192.168.1.50 8080")
        iotclient.fail("curl -fsS --max-time 5 http://192.168.1.50:8080/")
        iotclient.fail("ping -c1 -W2 192.168.1.50")
        router.succeed("journalctl -k | grep -q 'nft-drop-forward: .*IN=iot '")

    with subtest("IoT can't manage the router: no SSH, no exporters"):
        iotclient.succeed("ping -c1 -W2 192.168.20.1")
        # Control: the same ports on the same address are open from the LAN.
        client.succeed("nc -z -w 3 192.168.20.1 22")
        client.succeed("nc -z -w 3 192.168.20.1 9547")
        iotclient.fail("nc -z -w 3 192.168.20.1 22")
        iotclient.fail("nc -z -w 3 192.168.1.1 22")
        iotclient.fail("nc -z -w 3 192.168.20.1 9547")
        router.succeed("journalctl -k | grep -q 'nft-drop-input: .*IN=iot '")
        # The exporter still sees both subnets.
        client.succeed("curl -fsS --max-time 5 http://192.168.1.1:9547/metrics | grep '^kea_dhcp4' >/dev/null")

    with subtest("mDNS: Avahi on the router uses the LAN and IoT only"):
        router.wait_until_succeeds(
            "journalctl -u avahi-daemon | grep -q 'Joining mDNS multicast group on interface iot.IPv4'", timeout=60
        )
        router.succeed("journalctl -u avahi-daemon | grep -q 'Joining mDNS multicast group on interface br-lan.IPv4'")
        router.fail("journalctl -u avahi-daemon | grep -E 'multicast group on interface (ppp|tailscale|eth)'")
        # Watch the WAN (the ISP's end of the PPPoE link) and, as a control, gw's IoT side.
        isp.succeed("systemd-run --unit=wan-mdns tcpdump -ni ppp0 -U -w /root/wan-mdns.pcap udp port 5353")
        router.succeed("systemd-run --unit=iot-mdns tcpdump -ni iot -U -w /root/iot-mdns.pcap udp port 5353")
        isp.wait_until_succeeds("journalctl -u wan-mdns | grep -q 'listening on'", timeout=30)
        router.wait_until_succeeds("journalctl -u iot-mdns | grep -q 'listening on'", timeout=30)

    # client (untagged) and iotclient (VLAN 20) share the wire but not a VLAN: they
    # only hear each other's mDNS through gw.
    with subtest("mDNS: the LAN discovers and resolves an IoT device through gw"):
        client.wait_for_unit("avahi-daemon.service")
        client.wait_until_succeeds(
            "avahi-browse -prt _ipp._tcp"
            " | grep -q '^=;eth1;IPv4;lava-printer;_ipp._tcp;local;iotclient.local;192.168.20.165;631;'",
            timeout=120,
        )
        client.wait_until_succeeds("avahi-resolve-host-name -4 iotclient.local | grep -q '192.168.20.165'", timeout=60)

    with subtest("mDNS: IoT discovers a LAN device through gw"):
        iotclient.wait_until_succeeds(
            "avahi-browse -prt _hap._tcp"
            " | grep -q '^=;iot;IPv4;lan-hub;_hap._tcp;local;client.local;192.168.1.50;8080;'",
            timeout=120,
        )

    with subtest("mDNS: the router publishes nothing, and the WAN gets no mDNS"):
        client.fail("avahi-resolve-host-name -4 router.local | grep -q .")
        iotclient.fail("avahi-resolve-host-name -4 router.local | grep -q .")
        client.fail("avahi-browse -apt | grep -i router")
        router.succeed("systemctl stop iot-mdns")
        router.succeed("tcpdump -nr /root/iot-mdns.pcap | grep -q 5353")
        isp.succeed("systemctl stop wan-mdns")
        isp.succeed("test -s /root/wan-mdns.pcap")
        isp.succeed("test -z \"$(tcpdump -nr /root/wan-mdns.pcap)\"")

    with subtest("Unbound comes back by itself if it dies"):
        router.succeed("systemctl kill --signal=SIGKILL unbound.service")
        client.wait_until_succeeds("dig +short +time=2 +tries=1 @192.168.1.1 nas.lab.test | grep -qx 192.168.1.12", timeout=30)

    with subtest("Tailscale: router logs in and advertises the LAN and an exit node"):
        isp.wait_for_unit("headscale.service")
        isp.wait_for_open_port(443)
        isp.succeed("headscale users create test")
        user_id = isp.succeed("headscale users list -o json | jq -r '.[] | select(.name == \"test\") | .id'").strip()
        key = isp.succeed(f"headscale preauthkeys create --user {user_id} --reusable -o json | jq -r .key").strip()
        router.succeed(f"echo {key} > /run/ts-authkey && systemctl restart tailscaled-autoconnect.service")
        router.wait_until_succeeds("tailscale status --json | jq -e '.BackendState == \"Running\"'", timeout=120)
        remote.wait_for_unit("tailscaled.service")
        remote.succeed(f"tailscale up --login-server https://headscale --auth-key {key} --accept-routes")
        node_id = isp.wait_until_succeeds(
            "headscale nodes list -o json | jq -er '.[] | select(.given_name == \"router\") | .id'"
        ).strip()
        isp.wait_until_succeeds(
            "headscale nodes list -o json | jq -e '.[] | select(.given_name == \"router\")"
            " | (.available_routes // []) | index(\"192.168.1.0/24\") and index(\"192.168.20.0/24\") and index(\"0.0.0.0/0\")'",
            timeout=60,
        )
        isp.succeed(
            f"headscale nodes approve-routes --identifier {node_id} --routes 192.168.1.0/24,192.168.20.0/24,0.0.0.0/0,::/0"
        )

    with subtest("Tailscale: a remote tailnet device reaches the LAN through the router"):
        remote.wait_until_succeeds("curl -fsS --max-time 5 http://192.168.1.50:8080/ | grep lan >/dev/null", timeout=120)
        # Subnet routes are masqueraded: the LAN host sees the router.
        client.succeed("journalctl -u web | grep -q '192.168.1.1 - -'")

    with subtest("Tailscale: the tailnet reaches IoT; IoT can't reach the tailnet"):
        remote.wait_until_succeeds("curl -fsS --max-time 5 http://192.168.20.165:8080/ | grep iot >/dev/null", timeout=120)
        remote_ts_ip = remote.succeed("tailscale ip -4").strip()
        # The LAN can (control), IoT can't.
        client.succeed(f"ping -c1 -W3 {remote_ts_ip}")
        iotclient.fail(f"ping -c1 -W3 {remote_ts_ip}")

    with subtest("Tailscale: the router works as an exit node"):
        router_ts_ip = router.succeed("tailscale ip -4").strip()
        remote.succeed(f"tailscale set --exit-node={router_ts_ip}")
        remote.wait_until_succeeds("curl -sS --max-time 5 -o /dev/null http://192.0.2.1/exit-check", timeout=60)
        # Through the exit node, the internet sees the router's WAN address, not 203.0.113.2.
        isp.succeed("journalctl -u web | grep -q '192.0.2.2 - - .*GET /exit-check'")

    with subtest("PPPoE drops and comes back: the LAN gets internet again"):
        remote.succeed("tailscale set --exit-node=")
        isp.succeed("systemctl restart pppoe-server")
        router.wait_until_fails("ip -4 addr show ppp0 | grep -q 'inet 192.0.2.2'", timeout=120)
        router.wait_until_succeeds("ip -4 addr show ppp0 | grep -q 'inet 192.0.2.2'", timeout=180)
        router.succeed("ip route show default | grep -q ppp0")
        client.wait_until_succeeds("curl -fsS --max-time 5 http://192.0.2.1/ | grep internet >/dev/null", timeout=60)
  '';
}
