export interface VisitTokens {
  mint(floorVisitId: string): string;
  visitOf(token: string): string | undefined;
}

export function createVisitTokens(randomHex: () => string): VisitTokens {
  const visitsByToken = new Map<string, string>();

  return {
    mint: (floorVisitId) => {
      const token = randomHex();

      visitsByToken.set(token, floorVisitId);

      return token;
    },
    visitOf: (token) => visitsByToken.get(token),
  };
}
