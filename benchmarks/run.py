#!/usr/bin/env python3
"""Benchmark URLy against a PostgreSQL cluster owned by this process."""
import argparse
import concurrent.futures
from contextlib import closing, contextmanager
import hashlib
import http.client
import json
import math
import os
from pathlib import Path
import platform
import socket
import subprocess
import tempfile
import threading
import time


ROOT = Path(__file__).resolve().parents[1]
SCENARIOS = ("popular", "unique", "create", "mixed", "missing")


def free_port():
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        return listener.getsockname()[1]


def run_load(scenario, concurrency, seconds, size, port, trial):
    barrier = threading.Barrier(concurrency)
    start = time.perf_counter()

    def worker(index):
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
        latency = []
        statuses = {}
        redirects = errors = 0
        iteration = 0
        barrier.wait()
        deadline = start + seconds
        try:
            while time.perf_counter() < deadline:
                sequence = index + iteration * concurrency
                slug = 0 if scenario in ("popular", "mixed") else sequence % size
                create = scenario == "create" or (scenario == "mixed" and iteration % 10 == 0)
                path = "/api/urls" if create else f"/bench{slug:06d}"
                if scenario == "missing":
                    path = f"/missing{sequence:08d}"
                body = json.dumps({"url": f"https://created.example/{trial}/{sequence}",
                                   "expiresIn": "1h"}) if create else None
                began = time.perf_counter()
                try:
                    connection.request("POST" if create else "GET", path, body,
                                       {"Content-Type": "application/json"} if create else {})
                    response = connection.getresponse()
                    location = response.getheader("Location")
                    response.read()
                    status = response.status
                    correct = (
                        status == 201 if create else
                        status == 302 and location == f"http://127.0.0.1:{port}/link-not-found"
                        if scenario == "missing" else
                        status == 302 and location == f"https://destination.example/{slug}"
                    )
                    redirects += int(correct and not create and scenario != "missing")
                except (OSError, http.client.HTTPException):
                    connection.close()
                    status, correct = "transport_error", False
                latency.append((time.perf_counter() - began) * 1000)
                statuses[str(status)] = statuses.get(str(status), 0) + 1
                errors += int(not correct)
                iteration += 1
        finally:
            connection.close()
        return latency, statuses, redirects, errors

    with concurrent.futures.ThreadPoolExecutor(max_workers=concurrency) as executor:
        workers = list(executor.map(worker, range(concurrency)))
    elapsed = time.perf_counter() - start
    latencies = sorted(value for worker in workers for value in worker[0])
    statuses = {}
    for _, counts, _, _ in workers:
        for status, count in counts.items():
            statuses[status] = statuses.get(status, 0) + count
    requests = len(latencies)
    return {
        "scenario": scenario, "concurrency": concurrency, "elapsed_s": elapsed,
        "requests": requests, "rps": requests / elapsed, "statuses": statuses,
        "successful_redirects_per_second": sum(worker[2] for worker in workers) / elapsed,
        "error_rate": sum(worker[3] for worker in workers) / requests,
        "mean_ms": sum(latencies) / requests,
        **{f"p{p}_ms": latencies[math.ceil(requests * p / 100) - 1] for p in (50, 95, 99)},
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pg-bin", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--api-dll", type=Path, default=ROOT / "bin/Release/net8.0/urlshortener.dll")
    parser.add_argument("--scenarios", choices=SCENARIOS, nargs="+", default=SCENARIOS)
    parser.add_argument("--seconds", type=int, default=5)
    parser.add_argument("--dataset", type=int, default=10000)
    parser.add_argument("--concurrency", type=int, nargs="+", default=[1, 8, 32])
    parser.add_argument("--repeats", type=int, default=2)
    parser.add_argument("--redis-server", type=Path, help="Start a disposable loopback Redis server")
    parser.add_argument("--redis-unavailable", action="store_true", help="Configure the API with an unused local port")
    parser.add_argument("--projected-query", action="store_true", help="Explain the optimized lookup")
    args = parser.parse_args()
    if args.redis_server and args.redis_unavailable:
        parser.error("choose either disposable Redis or the outage scenario")
    if args.dataset > 1000000:
        parser.error("dataset must fit the six-digit synthetic slug suffix")
    if min(args.dataset, args.seconds, args.repeats, *args.concurrency) < 1:
        parser.error("dataset, seconds, repeats and concurrency must be positive")

    pg_port, api_port = free_port(), free_port()
    with (tempfile.TemporaryDirectory(prefix="urly-bench-", dir="/tmp") as directory,
          redis_instance(args.redis_server, args.redis_unavailable, directory) as redis):
        cluster = Path(directory) / "pg"
        # PostgreSQL uses only its private Unix socket. The HTTP client uses loopback.
        tools_env = {name: value for name, value in os.environ.items() if not name.startswith("PG")}
        app_env = {name: os.environ[name] for name in ("PATH", "HOME", "DOTNET_ROOT") if name in os.environ}
        app_env.update({
            "PORT": str(api_port),
            "ConnectionStrings__DefaultConnection": (
                f"Host={directory};Port={pg_port};Username=benchmark;Database=postgres"
            ),
            "ASPNETCORE_ENVIRONMENT": "Production", "RUN_MIGRATIONS": "1",
            "App__SeedDemoData": "false", "RateLimit__PermitLimit": "100000000",
            "Logging__LogLevel__Default": "Error",
        })

        if redis:
            app_env["ConnectionStrings__Redis"] = f"127.0.0.1:{redis['port']}"

        def pg(binary, *parameters):
            return subprocess.check_output([args.pg_bin / binary, *parameters],
                                           text=True, env=tools_env).strip()

        def sql(statement):
            return pg("psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-h", directory,
                      "-p", str(pg_port), "-U", "benchmark", "-d", "postgres", "-c", statement)

        pg("initdb", "-D", cluster, "-A", "trust", "-U", "benchmark", "--locale=C")
        pg("pg_ctl", "-D", cluster, "-w", "-l", Path(directory) / "pg.log", "-o",
           f"-h '' -p {pg_port} -k {directory} -c shared_preload_libraries=pg_stat_statements", "start")
        try:
            with tempfile.TemporaryFile() as log:
                app = subprocess.Popen(["dotnet", args.api_dll.resolve()],
                                       cwd=ROOT, env=app_env, stdout=log, stderr=log)
                try:
                    wait_for_api(app, api_port, log)
                    report = benchmark(args, sql, api_port, redis)
                finally:
                    app.terminate()
                    app.wait(timeout=30)
        finally:
            pg("pg_ctl", "-D", cluster, "-w", "-m", "fast", "stop")

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + "\n")


def wait_for_api(app, port, log):
    for _ in range(150):
        if app.poll() is not None:
            break
        connection = http.client.HTTPConnection("127.0.0.1", port, timeout=1)
        try:
            connection.request("GET", "/health")
            if connection.getresponse().status == 200:
                return
        except OSError:
            time.sleep(0.2)
        finally:
            connection.close()
    log.seek(0)
    raise RuntimeError(log.read().decode())


@contextmanager
def redis_instance(binary, unavailable, directory):
    if not binary and not unavailable:
        yield None
        return
    if unavailable:
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0))
            yield {"mode": "unavailable", "port": reserved.getsockname()[1]}
        return

    port = free_port()
    with tempfile.TemporaryFile() as log:
        redis = subprocess.Popen([binary, "--bind", "127.0.0.1", "--port", str(port),
                                  "--save", "", "--appendonly", "no", "--dir", directory,
                                  "--maxmemory", "64mb", "--maxmemory-policy", "allkeys-lru"],
                                 stdout=log, stderr=log)
        try:
            for _ in range(100):
                try:
                    info = redis_command(port, "INFO server")
                    if f"process_id:{redis.pid}" not in info.splitlines():
                        raise RuntimeError("Redis port belongs to a different process")
                    break
                except OSError:
                    time.sleep(0.05)
            else:
                log.seek(0)
                raise RuntimeError(log.read().decode())
            yield {"mode": "enabled", "port": port,
                   "version": subprocess.check_output([binary, "--version"], text=True).strip()}
        finally:
            redis.terminate()
            redis.wait(timeout=10)


def redis_command(port, command):
    with socket.create_connection(("127.0.0.1", port), timeout=3) as connection:
        connection.sendall((command + "\r\n").encode())
        with connection.makefile("rb") as response:
            header = response.readline()
            if header.startswith(b"$"):
                return response.read(int(header[1:])).decode()
            if not header.startswith(b"+"):
                raise RuntimeError(header.decode())
            return header[1:].decode().strip()


def redis_counts(port):
    info = redis_command(port, "INFO stats")
    return {key: int(value) for key, value in (line.split(":", 1) for line in info.splitlines() if ":" in line)
            if key in ("keyspace_hits", "keyspace_misses", "evicted_keys")}


def benchmark(args, sql, port, redis):
    sql("CREATE EXTENSION pg_stat_statements")
    sql(f"""INSERT INTO "Urls" ("UrlId", "OriginalUrl", "ShortenedUrl", "UserId",
          "CreatedAt", "IsActive", "LastSafetyCheckAt")
        SELECT 'bench' || lpad(i::text, 6, '0'), 'https://destination.example/' || i,
          'http://127.0.0.1:{port}/bench' || lpad(i::text, 6, '0'), 0, now(), true, now()
        FROM generate_series(0, {args.dataset - 1}) AS i""")
    sql('ANALYZE "Urls"')
    projections = {"baseline": "*"}
    if args.projected_query:
        xid = int(sql("""SELECT xmin::text FROM "Urls" WHERE "UrlId" = 'bench000000'"""))
        projections = {
            "miss": "xmin::text, \"OriginalUrl\", \"IsActive\", \"ExpiresAt\", \"LastSafetyCheckAt\"",
            "hit": f"""xmin::text, CASE WHEN xmin::text = '{xid}' THEN NULL ELSE "OriginalUrl" END,
                       "IsActive", "ExpiresAt", "LastSafetyCheckAt" """,
        }
    report = {
        "revision": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(),
        "assembly_sha256": hashlib.sha256(args.api_dll.read_bytes()).hexdigest(),
        "os": platform.platform(), "logical_cpus": os.cpu_count(), "python": platform.python_version(),
        "dotnet_sdk": subprocess.check_output(["dotnet", "--version"], text=True).strip(),
        "dotnet_runtimes": subprocess.check_output(["dotnet", "--list-runtimes"], text=True).splitlines(),
        "postgres": sql("SELECT version()"),
        "database_settings": {key: sql(f"SHOW {key}") for key in
                              ("max_connections", "shared_buffers", "fsync", "synchronous_commit")},
        "dataset": args.dataset, "seconds_per_trial": args.seconds, "repeats": args.repeats,
        "redis": {key: value for key, value in redis.items() if key != "port"} if redis else None,
        "explain_redirect": {
            mode: json.loads(sql(f"""EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)
                SELECT {projection} FROM "Urls" WHERE "UrlId" = 'bench000000' LIMIT 2"""))
            for mode, projection in projections.items()
        },
        "trials": [],
    }
    if args.redis_server:
        # Warm the API and database using the absence path, which does not cache entries.
        run_load("missing", 1, 1, args.dataset, port, "warmup")
        cold = []
        with closing(http.client.HTTPConnection("127.0.0.1", port, timeout=5)) as connection:
            for index in range(min(args.dataset, 100)):
                began = time.perf_counter()
                connection.request("GET", f"/bench{index:06d}")
                response = connection.getresponse()
                response.read()
                if response.status != 302 or response.getheader("Location") != f"https://destination.example/{index}":
                    raise RuntimeError("Unexpected cold-cache redirect response")
                cold.append((time.perf_counter() - began) * 1000)
        report["cold_sequential_ms"] = cold

    for repeat in range(args.repeats):
        for scenario in args.scenarios:
            for concurrency in args.concurrency:
                trial = f"{repeat}/{scenario}/{concurrency}"
                run_load("popular", 1, 1, args.dataset, port, "warmup")
                time.sleep(0.5)
                sql("SELECT pg_stat_statements_reset()")
                before = redis_counts(redis["port"]) if args.redis_server else {}
                result = run_load(scenario, concurrency, args.seconds, args.dataset, port, trial)
                if args.redis_server:
                    after = redis_counts(redis["port"])
                    result["redis"] = {key: after[key] - count for key, count in before.items()}
                time.sleep(0.5)
                statements = sql("""SELECT coalesce(json_agg(json_build_object(
                    'statement', split_part(query, E'\n', 1), 'calls', calls)), '[]')
                    FROM pg_stat_statements WHERE query ~* '^(SELECT|INSERT|UPDATE|DELETE) '
                    AND query ~ '"(Urls|Clicks)"'""")
                result["database_statement_calls"] = json.loads(statements)
                result["database_calls"] = sum(item["calls"] for item in result["database_statement_calls"])
                result["repeat"] = repeat + 1
                report["trials"].append(result)
                print(trial, round(result["rps"], 1), f"errors={result['error_rate']:.2%}", flush=True)
                sql('TRUNCATE "Clicks"; DELETE FROM "Urls" WHERE "ExpiresAt" IS NOT NULL')
    return report


if __name__ == "__main__":
    main()
