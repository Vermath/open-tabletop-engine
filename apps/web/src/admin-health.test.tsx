import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AdminAreaTabs, adminFindings, AdminHealth, type AdminCheck } from "./admin-health.js";
import { adminReason, adminReasonText } from "./admin-reasons.js";

const check = (label: string, area: AdminCheck["area"], codes: string[], loaded = true): AdminCheck => ({ label, area, codes, loaded, summary: "All fine" });
const health = (checks: AdminCheck[]) => renderToStaticMarkup(<AdminHealth checks={checks} onOpen={() => {}} />);

describe("server health", () => {
  it("counts each real problem once and keeps optional advice apart", () => {
    const checks = [
      check("Files", "storage", ["missing_storage_ref", "missing_storage_refs", "sqlite_backup_missing"]),
      check("Sign-in", "people", ["auth_oidc_unconfigured_in_production"]),
      check("AI", "ai", [])
    ];
    expect(adminFindings(checks).map((item) => item.title)).toEqual(["Some files are missing from storage", "There is no backup yet", "Single sign-on is not set up"]);
    const html = health(checks);
    expect(html).toContain("2 things need attention");
    expect(html).toMatch(/<summary>Good to know <span>1<\/span>/);
    expect(html).toMatch(/Working well[\s\S]*AI[\s\S]*All fine/);
    const tabs = renderToStaticMarkup(<AdminAreaTabs area="health" checks={checks} onSelect={() => {}} />);
    expect(tabs.match(/needs attention/g)).toHaveLength(1);
    expect(tabs).toContain('<option value="storage">Storage &amp; backups · Needs attention</option>');
    expect(tabs).toContain('<option value="log">Activity log</option>');
  });

  it("never calls a server healthy when a check did not load", () => {
    expect(health([check("AI", "ai", [])])).toContain("Your server is in good shape");
    const html = health([check("AI", "ai", []), check("Plugins", "plugins", [], false)]);
    expect(html).not.toContain("good shape");
    expect(html).toContain("Not checked: Plugins");
  });

  it("turns a code it has never seen into readable words", () => {
    expect(adminReason("new_disk_warning").title).toBe("New disk warning");
    expect(adminReason("constructor").title).toBe("Constructor");
    expect(adminReasonText(["failed_threads", "provider_failed_threads", "failed_jobs"])).toBe("Some AI chats failed. Some background work failed");
  });

  it("directs operators to check expired work before cancelling a final lease", () => {
    expect(adminReason("expired_job_leases").fix).toMatch(/attempts left/i);
    expect(adminReason("retry_exhausted_jobs").fix).toMatch(/check.*cancel/i);
    expect(adminReason("retry_exhausted_jobs").fix).not.toMatch(/retry/i);
  });

  it("explains the warnings the server raises by name", () => {
    const api = join(import.meta.dirname, "../../api/src");
    const raised = readdirSync(api).filter((name) => /^(admin-|sqlite-store|plugin-).*\.ts$/.test(name) && !name.includes(".test."))
      .flatMap((name) => [...readFileSync(join(api, name), "utf8").matchAll(/actionReasons\.push\("([a-z_]+)"\)/g)].map((match) => match[1]!));
    expect(raised.length).toBeGreaterThan(10);
    expect([...new Set(raised)].filter((code) => adminReason(code).fix === "Open this area for the details.")).toEqual([]);
  });
});
