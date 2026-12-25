# A server as people get it: systemd, a few users and nothing of ours. For tests only.
ARG SYSTEM
FROM ${SYSTEM}
# Some systems come with curl, others with wget. The script has to do with either.
ARG GETS
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      ca-certificates dbus-user-session iproute2 libpam-systemd openssl sudo systemd systemd-sysv \
      ${GETS} \
 && rm -rf /var/lib/apt/lists/* \
 # These reach for the hardware of the computer that the container runs on.
 && systemctl mask getty.target console-getty.service systemd-logind.service \
      systemd-modules-load.service systemd-udevd.service systemd-udev-trigger.service \
 && useradd --create-home --shell /bin/bash person \
 # Whoever rents the server, with a password for sudo, and a script that needs none.
 && useradd --create-home --shell /bin/bash --groups sudo owner \
 && echo owner:owner | chpasswd \
 && useradd --create-home --shell /bin/bash script \
 && echo 'script ALL=(ALL) NOPASSWD: ALL' >/etc/sudoers.d/script
ENV container=docker
STOPSIGNAL SIGRTMIN+3
CMD ["/sbin/init"]
