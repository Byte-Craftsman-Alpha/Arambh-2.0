import http from "node:http";
import { createServer as createViteServer } from "vite";
import dispatch from "../server/dispatch.mjs";

const PORT = Number(process.env.PORT) || 5173;
const HOST = process.env.HOST || "localhost";
const MAX_BODY = 4 * 1024 * 1024 + 65536;

function attachHelpers(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    if (!res.getHeader("Content-Type")) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify(data));
    return res;
  };
  res.send = (data) => {
    if (Buffer.isBuffer(data) || data instanceof Uint8Array) {
      res.end(data);
    } else if (typeof data === "object" && data !== null) {
      return res.json(data);
    } else {
      res.end(data ?? "");
    }
    return res;
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method || "GET")) {
      resolve(undefined);
      return;
    }
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve(undefined);
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8");
      const ct = String(req.headers["content-type"] || "").toLowerCase();
      if (ct.includes("application/json")) {
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
        }
        return;
      }
      resolve(raw);
    });
    req.on("error", reject);
  });
}

let vite;
const httpServer = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  if (url.pathname.startsWith("/api/")) {
    attachHelpers(res);
    req.query = Object.fromEntries(url.searchParams.entries());
    try {
      req.body = await readBody(req);
      await dispatch(req, res);
    } catch (err) {
      if (!res.headersSent) {
        res
          .status(err?.status || 500)
          .json({ error: err?.status ? err.message : "Local API server error." });
      } else {
        res.end();
      }
    }
    return;
  }
  vite.middlewares(req, res);
});

vite = await createViteServer({
  server: {
    middlewareMode: true,
    hmr: { server: httpServer },
  },
  appType: "spa",
});

httpServer.listen(PORT, HOST, () => {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY,
  );
  console.log(`\n  Aarambh 2.0 full-stack local server running at:\n`);
  console.log(`    http://${HOST}:${PORT}\n`);
  if (!configured) {
    console.log(
      "  Warning: .env is missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.",
    );
    console.log(
      "  Add them to .env (see .env.example) so /api/* routes and the live leaderboard can connect to Supabase.\n",
    );
  } else {
    console.log("  Frontend + /api/* routes (including /api/leaderboard) are active.\n");
  }
});
