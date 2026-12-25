# Builds our programs for Linux, on the oldest system that they have to run on. PostgreSQL needs its
# glibc as well, so nothing here may be newer.
FROM rust:1.100.1-slim-bookworm@sha256:e7e97f5b70b6b2ddad4aa07a235d2cf56863618ea254483aebf9e93fbac6f3bc
# OpenSSL and D-Bus are compiled into the command line, which is one file that needs nothing else.
RUN apt-get update \
 && apt-get install -y --no-install-recommends make musl-tools perl pkg-config \
 && rm -rf /var/lib/apt/lists/* \
 && rustup target add "$(uname -m)-unknown-linux-musl"
