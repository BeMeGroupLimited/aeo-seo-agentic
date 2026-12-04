#!/bin/sh
# Runs once on a fresh volume (docker-entrypoint-initdb.d).
# One database per site, each owned by its own role. No role can connect to
# another site's database (CONNECT is revoked from PUBLIC).
set -eu

create_site() {
	role="$1"
	password="$2"
	psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
		-v role="$role" -v password="$password" <<-'SQL'
		CREATE ROLE :"role" LOGIN PASSWORD :'password';
		CREATE DATABASE :"role" OWNER :"role";
		REVOKE ALL ON DATABASE :"role" FROM PUBLIC;
		GRANT CONNECT, TEMPORARY ON DATABASE :"role" TO :"role";
	SQL
	psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$role" -v role="$role" <<-'SQL'
		ALTER SCHEMA public OWNER TO :"role";
	SQL
}

create_site site_beme "$SITE_BEME_DB_PASSWORD"
create_site site_b "$SITE_B_DB_PASSWORD"
