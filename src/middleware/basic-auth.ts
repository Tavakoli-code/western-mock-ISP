import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

function secureEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}

export function basicAuth(
  realm: string,
  credentials: () => { username: string; password: string } | null,
): RequestHandler {
  return (req, res, next) => {
    const expected = credentials();
    if (!expected) return res.status(503).send("Customer portal is disabled");
    const header = req.header("authorization");
    const decoded = header?.startsWith("Basic ")
      ? Buffer.from(header.slice(6), "base64").toString("utf8")
      : "";
    const separator = decoded.indexOf(":");
    if (separator < 0 ||
        !secureEqual(decoded.slice(0, separator), expected.username) ||
        !secureEqual(decoded.slice(separator + 1), expected.password)) {
      res.setHeader("WWW-Authenticate", `Basic realm="${realm}"`);
      return res.status(401).send("Authentication required");
    }
    return next();
  };
}

export const requireAdminAuth = basicAuth("Western ISP Admin", () => ({
  username: process.env.ADMIN_USERNAME?.trim() || "admin",
  password: process.env.ADMIN_PASSWORD?.trim() || "change-me-now",
}));
