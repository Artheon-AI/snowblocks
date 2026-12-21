if [[ -z "${SNOWBLOCKS_DATABASE_SOCKET:-}" ]]; then
    if [[ -r .data/postgres/postmaster.pid ]]; then
        SNOWBLOCKS_DATABASE_SOCKET="$(sed -n '5p' .data/postgres/postmaster.pid)"
    fi
    if [[ -z "${SNOWBLOCKS_DATABASE_SOCKET:-}" || ! -S "$SNOWBLOCKS_DATABASE_SOCKET/.s.PGSQL.5432" ]]; then
        echo "Start just dev or set SNOWBLOCKS_DATABASE_SOCKET first." >&2
        exit 1
    fi
    export SNOWBLOCKS_DATABASE_SOCKET
fi
