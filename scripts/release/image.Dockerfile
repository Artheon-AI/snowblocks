# Snowblocks for Docker Compose, from what the package of the server has. The base has a glibc and
# certificates, and no shell or package manager.
FROM scratch AS empty
WORKDIR /files

FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f
COPY . /opt/snowblocks
# A new volume inherits this owner. Only Compose with that volume sets SNOWBLOCKS_FILES.
COPY --from=empty --chown=65532:65532 --chmod=0700 /files /files
ENV PATH=/opt/snowblocks/bin \
    SNOWBLOCKS_RUNS_IN=compose \
    SNOWBLOCKS_WEB_DIR=/opt/snowblocks/web \
    SNOWBLOCKS_DATABASE_SOCKET=/run/snowblocks
USER 65532:65532
EXPOSE 3001
# Often until it is ready, and then seldom. An older Docker looks every 30 seconds from the start.
HEALTHCHECK --interval=30s --timeout=5s --start-period=2m --start-interval=1s CMD ["snowblocks-server", "--ready"]
CMD ["snowblocks-server"]
