# TrueNAS SCALE VM 202: STOPPED, kept only as a rollback option.
#
# Pool "main" (2x 16TB mirror) is now imported directly on the nas Proxmox host,
# which serves the media export over kernel NFS at 192.168.1.2 (a secondary address
# on vmbr0). The path is unchanged: /mnt/main/nfs/vols/pvc-000f1e6c-...
# (see cluster/apps/media/plex/media-pvc.yaml). Host setup lives in the codex runbook "nas".
#
# The SATA controller passthrough (hostpci0) is removed. If this VM started with it,
# QEMU would pull the controller away from the host while the pool is imported.
# Rollback: export the pool on the host, restore vfio.conf, re-add the hostpci block and
# set started/on_boot back to true. Delete this file once the rollback window has passed.

locals {
  truenas_scale_version = "24.10.2"
  truenas_scale_iso_url = "https://download.truenas.com/TrueNAS-SCALE-ElectricEel/24.10.2/TrueNAS-SCALE-24.10.2.iso"
}

resource "proxmox_virtual_environment_download_file" "truenas_scale_iso" {
  node_name    = "nas"
  content_type = "iso"
  datastore_id = "local"
  url          = local.truenas_scale_iso_url
  file_name    = "TrueNAS-SCALE-${local.truenas_scale_version}.iso"
  overwrite    = false
}

resource "proxmox_virtual_environment_vm" "truenas_scale" {
  name            = "TrueNAS-Scale"
  node_name       = "nas"
  vm_id           = 202
  stop_on_destroy = true
  started         = false # Rollback only; the host serves the pool now
  on_boot         = false # Must never auto-start (see header)
  bios            = "seabios"
  machine         = "q35"                # PCIe bus required for HDD passthrough; SeaBIOS avoids OVMF/passthrough boot issues
  scsi_hardware   = "virtio-scsi-single" # One I/O thread per disk via iothread=true
  tags            = ["rollback"]

  agent {
    enabled = true
  }

  # 4 cores, default cpuunits (was 2 cores + units 50 on the 4-core N5105 nas).
  # nas is a Ryzen 7 5800U (8C/16T) since 2026-11-20 — ZFS scrub/checksums and NFS
  # get real cores without starving cp-03 or worker-02.
  cpu {
    cores = 4
    type  = "host" # Exposes AES-NI to ZFS; avoids SMB CPU spikes with kvm64
    units = 100
  }

  # 8192 (was 12288, was 16384): the 31 GiB nas host was RAM-overcommitted
  # (12 + worker-02 14 + cp-03 6 = 32 GiB) — ~0.7 GiB free, 2 GiB swapped, ksmd
  # burning ~25% of a core. 8 GiB (TrueNAS SCALE minimum) leaves ~11 GiB free.
  # Applied live 2026-10-31; this keeps an apply from re-inflating it.
  memory {
    dedicated = 8192
  }

  # Boot disk — stores SCALE OS only, not data
  # virtio-scsi-single + iothread gives each disk its own I/O thread (~40% faster than shared controller)
  disk {
    datastore_id = "local-lvm"
    interface    = "scsi0"
    size         = 32
    file_format  = "raw"
    discard      = "on"
    iothread     = true
  }

  cdrom {
    interface = "ide2"
    file_id   = proxmox_virtual_environment_download_file.truenas_scale_iso.id
  }

  # Disk first — once TrueNAS is installed, it boots from disk regardless of ISO presence
  boot_order = ["scsi0", "ide2"]

  network_device {
    bridge      = "vmbr0"
    mac_address = "BC:24:11:5C:A1:E0" # fixed MAC — reserve 192.168.1.3 in OPNSense
  }

  operating_system {
    type = "l26"
  }

  # The ZFS data pool "main" (2x 16TB mirror) lives on disks attached to the onboard
  # ignore_changes = [disk]: the scsi0 boot disk was created by this resource, but
  # disks were historically attached out-of-band (by-id data disks). Keep a future
  # apply from ever detaching or recreating a disk.
  lifecycle {
    ignore_changes = [disk]
  }
}

# PCI resource mapping for the onboard ASMedia ASM1166 6-port SATA controller on nas
# (Topton Ryzen 7 5800U board). Unused while the host owns the controller; kept for rollback.
resource "proxmox_virtual_environment_hardware_mapping_pci" "nas_asm1166" {
  name    = "nas-asm1166"
  comment = "ASMedia ASM1166 SATA (nas onboard) for TrueNAS pool main"
  map = [
    {
      id           = "1b21:1166"
      node         = "nas"
      path         = "0000:04:00.0"
      iommu_group  = 14
      subsystem_id = "1b21:2116"
    }
  ]
}
