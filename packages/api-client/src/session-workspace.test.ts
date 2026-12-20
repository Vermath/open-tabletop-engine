import type { OrganizationWorkspace, SessionWorkspaceResources as ContractResources } from "@open-tabletop/api-contracts";
import { expect, expectTypeOf, it } from "vitest";
import { OpenTabletopClient, type OrganizationWorkspaceInfo, type PublicSession, type SessionInfo, type SessionWorkspaceResources } from "./index.js";

it("requests workspace resources only on an explicit session read", async () => {
  expectTypeOf<Parameters<OpenTabletopClient["session"]>>().toEqualTypeOf<[options?: { include?: "workspace" }]>();
  expectTypeOf<PublicSession["activeOrganizationId"]>().toEqualTypeOf<string | undefined>();
  expectTypeOf<SessionInfo["organization"]>().toEqualTypeOf<OrganizationWorkspace | undefined>();
  expectTypeOf<SessionInfo["organizations"]>().toEqualTypeOf<OrganizationWorkspaceInfo[] | undefined>();
  expectTypeOf<SessionInfo["workspaceResources"]>().toEqualTypeOf<ContractResources | undefined>();

  const basic = { user: { id: "u1" }, session: { activeOrganizationId: "org1" }, memberships: [] };
  const workspaceResources: SessionWorkspaceResources = { campaigns: [], organizationMembers: [] };
  const expanded = { ...basic, organization: { id: "org1" }, organizations: [{ id: "org1", role: "member" }], workspaceResources };
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const client = new OpenTabletopClient("https://table.test", {
    fetch: async (input, init) => {
      const url = String(input);
      requests.push({ url, init });
      return Response.json(url.endsWith("?include=workspace") ? expanded : basic);
    },
  });

  expect(await client.session()).toEqual(basic);
  expect(await client.session({ include: "workspace" })).toEqual(expanded);
  expect(await client.session({})).toEqual(basic);
  const plain = "https://table.test/api/v1/auth/session";
  expect(requests.map(({ url }) => url)).toEqual([plain, plain + "?include=workspace", plain]);
  expect(requests[0]!.init?.method).toBe("GET");
  expect(requests[1]!.init).toEqual(requests[0]!.init);
});

it("accepts an older host's plain response without additional workspace requests", async () => {
  let reads = 0;
  const client = new OpenTabletopClient("https://table.test", {
    fetch: async () => {
      reads++;
      return Response.json({ user: { id: "u1" }, memberships: [] });
    },
  });
  const session = await client.session({ include: "workspace" });
  expect(session.user.id).toBe("u1");
  expect(session.workspaceResources).toBeUndefined();
  expect(reads).toBe(1);
});
