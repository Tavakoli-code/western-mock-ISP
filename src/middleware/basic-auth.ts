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

export const requireAdminAuth: RequestHandler = (req, res, next) => {
  const expectedUsername = process.env.ADMIN_USERNAME?.trim() || "admin";
  const expectedPassword = process.env.ADMIN_PASSWORD?.trim() || "change-me-now";
  const header = req.header("authorization");

  if (!header?.startsWith("Basic ")) {
    res.setHeader("WWW-Authenticate", 'Basic realm="Western ISP Admin"');
    return res.status(401).send("Authentication required");
  }

  let decoded = "";

  try {
    decoded = Buffer.from(header.slice(6), "base64").toString("utf8");
  } catch {
    res.setHeader("WWW-Authenticate", 'Basic realm="Western ISP Admin"');
    return res.status(401).send("Invalid authentication header");
  }

  const separator = decoded.indexOf(":");
  const username = separator >= 0 ? decoded.slice(0, separator) : decoded;
  const password = separator >= 0 ? decoded.slice(separator + 1) : "";

  if (!secureEqual(username, expectedUsername) || !secureEqual(password, expectedPassword)) {
    res.setHeader("WWW-Authenticate", 'Basic realm="Western ISP Admin"');
    return res.status(401).send("Invalid credentials");
  }

  return next();
};
