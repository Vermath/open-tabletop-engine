import type { Token, TokenFace, TokenFaceCommand, TokenFaceSet } from "@open-tabletop/core";

// Private choices travel beside tokens, never inside them. The board and its
// optimistically pasted copies only need the active imageAssetId.
export type PrivateTokenFaces = Pick<TokenFaceSet, "tokenId" | "faces">;
export interface TokenFaceState {
  faces: TokenFace[] | null;
  imageAssetId: string | null;
}
export interface TokenFaceHistory {
  kind: "token.faces";
  token: Pick<Token, "id" | "sceneId">;
  before: TokenFaceState;
  after: TokenFaceState;
}
export type ChangeTokenFace = (token: Token, before: TokenFaceState, command: TokenFaceCommand) => Promise<void>;

export function tokenFaceState(token: Token, sets?: PrivateTokenFaces[]): TokenFaceState {
  return { faces: sets?.find((set) => set.tokenId === token.id)?.faces ?? null, imageAssetId: token.imageAssetId ?? null };
}

export function sameTokenFaces(left: TokenFaceState, right: TokenFaceState): boolean {
  return left.imageAssetId === right.imageAssetId && left.faces?.length === right.faces?.length &&
    (left.faces?.every((face, index) => face.imageAssetId === right.faces?.[index]?.imageAssetId && face.label === right.faces[index]?.label) ?? true);
}

export function copyTokenFaces(sets: PrivateTokenFaces[] | undefined, sources: Token[], copies = sources) {
  if (!sets?.length) return undefined;
  const ids = new Map(sources.map((token, index) => [token.id, copies[index]?.id]));
  const copied = sets.flatMap(({ tokenId, faces }) => {
    const id = ids.get(tokenId);
    return id ? [{ tokenId: id, faces }] : [];
  });
  return copied.length ? copied : undefined;
}

export function replaceTokenFaces(sets: PrivateTokenFaces[] | undefined, tokens: Pick<Token, "id">[], next?: PrivateTokenFaces[]) {
  if (!sets) return;
  const ids = new Set(tokens.map((token) => token.id));
  return [...sets.filter((set) => !ids.has(set.tokenId)), ...next ?? []];
}
