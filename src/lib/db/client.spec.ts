import { createServer, type AddressInfo, type Socket } from "node:net";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, dbAvailable, getDb, getSql, schema } from "./client";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("database release boundary", () => {
  it("does not initialize an optional database during promoted builds", () => {
    vi.stubEnv("RADIUS_DATA_MODE", "promoted");
    vi.stubEnv("DATABASE_URL", "postgres://example.invalid/radius");

    expect(dbAvailable()).toBe(false);
    expect(getDb()).toBeNull();
    expect(getSql()).toBeNull();
  });
});

const TEXT = 25;
const int16 = (value: number) => Buffer.from([value >> 8, value & 255]);
const int32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeInt32BE(value);
  return bytes;
};
const cString = (value: string) => Buffer.from(`${value}\0`);
const message = (type: string, ...parts: Buffer[]) => {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from(type), int32(body.length + 4), body]);
};

/**
 * Just enough of the Postgres wire protocol for one text column, so the real
 * driver runs without a database. Every query answers with one row, "concert",
 * except the two that stop after three rows of their answer have been sent:
 * `slow_archive` waits to be cancelled, `limited_archive` hits the server's
 * own statement timeout. New connections wait while `login` is pending.
 */
function startFakePostgres() {
  const executed: string[] = [];
  const opening = { count: 0, login: Promise.resolve() };
  const cancelByPid = new Map<number, () => void>();
  const sockets = new Set<Socket>();
  let pids = 0;

  const server = createServer((socket) => {
    const pid = (pids += 1);
    let incoming: Buffer = Buffer.alloc(0);
    let started = false;
    let statement = "";
    let answered = Promise.resolve();
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => undefined);

    const rows = (...slugs: string[]) => slugs.forEach((slug) =>
      socket.write(message("D", int16(1), int32(slug.length), Buffer.from(slug))));
    const stop = (reason: string) => socket.write(message(
      "E", cString("SERROR"), cString("C57014"), cString(`M${reason}`), Buffer.from([0]),
    ));

    async function execute() {
      executed.push(statement);
      if (statement.includes("pg_catalog.pg_type")) {
        socket.write(message("C", cString("SELECT 0")));
      } else if (statement.includes("slow_archive")) {
        rows("one", "two", "three");
        await new Promise<void>((resolve) => cancelByPid.set(pid, resolve));
        stop("canceling statement due to user request");
      } else if (statement.includes("limited_archive")) {
        rows("one", "two", "three");
        stop("canceling statement due to statement timeout");
      } else {
        rows("concert");
        socket.write(message("C", cString("SELECT 1")));
      }
    }

    async function answer(type: string, body: Buffer) {
      if (type === "P") {
        // Parse: statement name, then its text.
        const text = body.subarray(body.indexOf(0) + 1);
        statement = text.toString("utf8", 0, text.indexOf(0));
        socket.write(message("1"));
      } else if (type === "D") {
        const parameters = new Set(statement.match(/\$\d+/g)).size;
        socket.write(message("t", int16(parameters), ...Array.from({ length: parameters }, () => int32(TEXT))));
        socket.write(message(
          "T", int16(1), cString("slug"), int32(0), int16(0), int32(TEXT), int16(-1), int32(-1), int16(0),
        ));
      } else if (type === "B") {
        socket.write(message("2"));
      } else if (type === "E") {
        await execute();
      } else if (type === "S") {
        socket.write(message("Z", Buffer.from("I")));
      }
    }

    socket.on("data", (chunk: Buffer) => {
      incoming = Buffer.concat([incoming, chunk]);
      for (;;) {
        const lengthAt = started ? 1 : 0;
        if (incoming.length < lengthAt + 4) return;
        const size = lengthAt + incoming.readInt32BE(lengthAt);
        if (incoming.length < size) return;
        const type = incoming.toString("latin1", 0, lengthAt);
        const body = incoming.subarray(lengthAt + 4, size);
        incoming = incoming.subarray(size);
        if (started) {
          answered = answered.then(() => answer(type, body));
        } else if (body.readInt32BE(0) === 80877102) {
          // A cancel request arrives on its own connection and names the
          // connection to stop.
          cancelByPid.get(body.readInt32BE(4))?.();
          socket.end();
          return;
        } else {
          started = true;
          opening.count += 1;
          void opening.login.then(() => socket.write(Buffer.concat([
            message("R", int32(0)),
            message("K", int32(pid), int32(7)),
            message("Z", Buffer.from("I")),
          ])));
        }
      }
    });
  });

  return {
    executed,
    opening,
    listen: () => new Promise<number>((resolve) =>
      server.listen(0, "127.0.0.1", () => resolve((server.address() as AddressInfo).port))),
    close: () => new Promise<void>((resolve) => {
      sockets.forEach((socket) => socket.destroy());
      server.close(() => resolve());
    }),
  };
}

// December 2026 error audit, two faults in postgres 3.x. Event pages crashed 36
// times in 7 days on `row.snapshot` of an undefined row: rows are numbered with
// a counter that a query stopped early leaves raised, so the next answer, often
// for another request, started with empty slots, and an event that exists could
// also read as missing. A query cancelled before it was sent left the one
// connection unused, so later reads waited until Vercel stopped the page.
describe("an answer that follows an interrupted query on the shared connection", () => {
  let server: ReturnType<typeof startFakePostgres>;

  beforeEach(async () => {
    server = startFakePostgres();
    const port = await server.listen();
    vi.stubEnv("RADIUS_DATA_MODE", "");
    vi.stubEnv("DATABASE_URL", `postgres://radius:radius@127.0.0.1:${port}/radius?pgbouncer=true`);
  });

  afterEach(async () => {
    await closeDb();
    await server.close();
  });

  const readers: Record<string, () => PromiseLike<{ slug: string }[]>> = {
    "a tagged query": () =>
      getSql()!<{ slug: string }[]>`select slug from event_slug_aliases where slug = ${"concert"}`,
    "a drizzle query": () =>
      getDb()!
        .select({ slug: schema.eventSlugAliases.slug })
        .from(schema.eventSlugAliases)
        .where(eq(schema.eventSlugAliases.slug, "concert")),
  };

  describe.each(Object.entries(readers))("%s", (_reader, read) => {
    it("is whole after the app stops waiting for the earlier query", async () => {
      const slow = getSql()!`select slug from slow_archive where slug <> ${"concert"}`;
      const interrupted = slow.then(() => "answered", (error: { code?: string }) => error.code);
      await vi.waitFor(() => expect(server.executed.at(-1)).toContain("slow_archive"));
      // Another request is already waiting for the one connection.
      const next = read().then((rows) => rows);
      slow.cancel();

      expect(await interrupted).toBe("57014");
      expect(await next).toEqual([{ slug: "concert" }]);
      expect(await read()).toEqual([{ slug: "concert" }]);
    });

    it("is whole after the server's own time limit stops the earlier query", async () => {
      const limited = getSql()!`select slug from limited_archive where slug <> ${"concert"}`;
      await expect(limited).rejects.toMatchObject({ code: "57014" });

      expect(await read()).toEqual([{ slug: "concert" }]);
    });

    it("arrives after the app gives up on a query while the connection is opening", async () => {
      let finishLogin = () => {};
      server.opening.login = new Promise((resolve) => { finishLogin = resolve; });
      const early = getSql()!`select slug from event_saves where slug = ${"concert"}`;
      const interrupted = early.then(() => "answered", (error: { code?: string }) => error.code);
      await vi.waitFor(() => expect(server.opening.count).toBe(1));
      early.cancel();
      finishLogin();

      expect(await interrupted).toBe("57014");
      expect(await read()).toEqual([{ slug: "concert" }]);
      expect(server.executed.join()).not.toContain("event_saves");
    }, 2_000);

    it("arrives after the app gives up on a query before it is sent", async () => {
      await read();
      const early = getSql()!`select slug from event_saves where slug = ${"concert"}`;
      const interrupted = early.then(() => "answered", (error: { code?: string }) => error.code);
      early.cancel();

      expect(await interrupted).toBe("57014");
      expect(await read()).toEqual([{ slug: "concert" }]);
      expect(server.executed.join()).not.toContain("event_saves");
    }, 2_000);
  });
});
