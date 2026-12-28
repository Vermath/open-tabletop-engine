import { expect, it } from "vitest";
import { hasPermission, permissionsForRole } from "./permissions.js";
import type { PermissionGrant, PermissionName, UserRole } from "./types.js";

const now = new Date("2026-01-01T00:00:00Z");
const stamp = { id: "id", campaignId: "table", createdAt: now.toISOString(), updatedAt: now.toISOString() };

it("preserves additive role and grant decisions for the full subject and expiry matrix", () => {
  const roles: (UserRole | undefined)[] = ["owner", "gm", "assistant_gm", "player", "observer", "plugin", "ai_assistant", undefined];
  const permissions: PermissionName[] = [
    "journal.read", "campaign.update", "token.move", "actor.readPrivate", "scene.read", "handout.create",
    "campaign.delete", "chat.read", "dice.roll", "journal.readSecret", "actor.update", "world.create",
  ];
  let cases = 0;
  for (const role of roles) for (const permission of permissions) {
    const members = role ? [{ ...stamp, userId: "reader", role }] : [];
    const roleAllows = role ? permissionsForRole(role).includes(permission) : false;
    for (const subjectType of ["role", "user", "plugin"] as const) {
      for (const expiresAt of [now.toISOString(), "2035-01-01", "bad-date", undefined]) {
        for (const otherCampaign of [false, true]) for (const match of [true, false]) {
          const grant: PermissionGrant = {
            ...stamp, campaignId: otherCampaign ? "other" : "table", subjectType,
            subjectId: subjectType === "role" ? role ?? "missing" : "reader",
            permissions: match ? [permission] : [], expiresAt,
          };
          const grantAllows = !otherCampaign && match && (expiresAt === undefined || expiresAt === "2035-01-01") &&
            (subjectType === "user" || (subjectType === "role" && !!role));
          expect(hasPermission({ userId: "reader", campaignId: "table", members, permission, grants: [grant], now }))
            .toBe(roleAllows || grantAllows);
          cases++;
        }
      }
    }
  }
  expect(cases).toBe(4608);
});

it("avoids even inspecting grants on a role allowance", () => {
  expect(hasPermission({
    userId: "reader", campaignId: "table", permission: "journal.read",
    members: [{ ...stamp, userId: "reader", role: "gm" }],
    get grants(): PermissionGrant[] { throw new Error("Redundant grant scan"); },
  })).toBe(true);
});
