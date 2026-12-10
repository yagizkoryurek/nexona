import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_AUTHENTICATED_PATH,
  safeRedirectPath,
} from "./auth-redirect.ts";

const APP = "https://app.example";

test("rejects values that leave the site", () => {
  for (const next of [
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "/\r/evil.example",
  ]) {
    assert.equal(
      safeRedirectPath(next),
      DEFAULT_AUTHENTICATED_PATH,
      JSON.stringify(next),
    );
  }
});

test("keeps same-site paths with a query and fragment", () => {
  const next = "/dashboard/ats-checker?id=1#top";
  assert.equal(safeRedirectPath(next), next);
  assert.equal(new URL(next, APP).origin, APP);
});
