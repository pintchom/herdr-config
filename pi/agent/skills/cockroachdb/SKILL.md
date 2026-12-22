---
name: cockroachdb
description: CockroachDB rules and patterns. Use whenever writing, reviewing, or debugging anything that touches CockroachDB - SQL, schema and index design, primary keys, migrations and DDL, transactions and retry logic (SQLSTATE 40001), ORM setup (Prisma, Django, SQLAlchemy, TypeORM, GORM, Hibernate/JPA, Spring, Rails, Sequelize), connection pools and strings, batching, docker-compose/Dockerfile/Terraform DB config, monitoring, backups, upgrades, and cluster operations.
---

# CockroachDB

## Non-negotiables (apply to every DB change)

1. **Retry the whole transaction on 40001.** Wrap every write transaction in a retry loop with exponential backoff + jitter. Never use SAVEPOINT / ROLLBACK TO SAVEPOINT as retry. Never retry non-retryable errors (23xxx, 42xxx).
2. **UUID primary keys** with `gen_random_uuid()`. Never SERIAL / BIGSERIAL / IDENTITY. Use hash-sharded indexes when time ordering is needed.
3. **One DDL per implicit transaction.** Never wrap multiple DDL in BEGIN/COMMIT (exception: DDL on a table created in the same transaction). Use `autocommit_before_ddl = on` with ORM migration tools.
4. **Explicit column lists.** No `SELECT *` in application code or prepared statements.
5. **Short transactions.** Under 10 statements and 4MB total; rows under 1MB. No external API calls inside a transaction.
6. **Batch writes.** Multi-row INSERT / executeBatch / executemany, 128–256 rows per batch. Never row-by-row loops.
7. **Use the CockroachDB ORM adapter/dialect**, not the plain PostgreSQL one.
8. **`sslmode=verify-full` outside local dev.**

## Which reference to read

Read the matching file(s) before writing or reviewing code. Paths are relative to this skill's directory.

| Task | Read |
|---|---|
| Writing or reviewing SQL, schema, indexes, EXPLAIN plans, multi-region tables, Postgres compatibility | [references/sql.md](references/sql.md) |
| Application code that talks to the DB: retry wrappers per language, ORM config, connection pools, batching, transaction size | [references/app-patterns.md](references/app-patterns.md) |
| Java / Kotlin / Scala with JPA, Hibernate, Spring, or JavaEE; set-based CTE operations | [references/java-jpa-spring.md](references/java-jpa-spring.md) |
| Cluster ops: monitoring/alerts, diagnostic queries, backups, upgrades, changefeeds, node maintenance, capacity, infra config (Terraform, Prometheus, Makefiles, shell scripts) | [references/operations.md](references/operations.md) |

## Notes on the references

- **MCP tools listed in the references are not available** in this harness unless an MCP extension is installed. Use the `cockroach sql` or `ccloud` CLI through bash instead, and only when the user has asked you to run commands against a database.
- **Session guardrail values differ between files.** `sql.md` uses strict values (`transaction_rows_read_err = 200`); `app-patterns.md` uses looser ones (`10000`). Start strict in dev/test and loosen once queries are verified.
- **Ops procedures are destructive.** Never run drain, decommission, node wipe, version finalize, `debug compact`, or restore yourself. Show the commands and let the user run them.
