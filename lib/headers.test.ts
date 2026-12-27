import { unstable_getResponseFromNextConfig } from "next/experimental/testing/server";
import { expect, test } from "vitest";
import nextConfig from "../next.config";

test.each(["/", "/sign-in", "/sprite/abc123", "/api/draw", "/api/cron/expired-sprites"])(
  "%s refuses to be framed",
  async (path) => {
    const { headers } = await unstable_getResponseFromNextConfig({
      url: `https://example.com${path}`,
      nextConfig,
    });
    expect(headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(headers.get("x-frame-options")).toBe("DENY");
  },
);
