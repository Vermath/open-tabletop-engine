import { afterEach, describe, expect, it, vi } from "vitest";
import { initialInviteToken, rememberSsoSetup, takeSsoSetup } from "./startup-state.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("entry state", () => {
  it("never guesses between multiple invitation codes", () => {
    const location = { search: "?invite=oti_first" };
    vi.stubGlobal("window", { location });
    expect(initialInviteToken()).toBe("oti_first");
    location.search += "&invite=oti_second";
    expect(initialInviteToken()).toBe("");
  });

  it("returns one short-lived setup choice across SSO and never stores an invitation or a user", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", {
      getItem: (key: string) => store.get(key),
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key)
    });
    const time = vi.spyOn(Date, "now").mockReturnValue(1);
    rememberSsoSetup("ember-vault");
    expect(JSON.parse([...store.values()][0]!)).toEqual({ setup: "ember-vault", expires: 600_001 });
    expect(takeSsoSetup()).toBe("ember-vault");
    expect(takeSsoSetup()).toBeUndefined();
    rememberSsoSetup("campaign");
    time.mockReturnValue(600_001);
    expect(takeSsoSetup()).toBeUndefined();
    expect(store.size).toBe(0);
    rememberSsoSetup("campaign");
    rememberSsoSetup(undefined);
    expect(takeSsoSetup()).toBeUndefined();
    store.set("otte:ssoSetup", JSON.stringify({ setup: "other-action", expires: 700_001 }));
    expect(takeSsoSetup()).toBeUndefined();
    expect(store.size).toBe(0);
  });

  it("leaves sign-in usable if tab storage is blocked", () => {
    const deny = () => { throw new Error("blocked"); };
    vi.stubGlobal("sessionStorage", { getItem: deny, setItem: deny });
    rememberSsoSetup("campaign");
    expect(takeSsoSetup()).toBeUndefined();
  });
});
