/** How many `--chart-arm-N` variables the theme defines. */
export const ARM_PALETTE_SIZE = 8;

/** The colour of each arm, by its place in the experiment file, so an arm looks the same in every chart and in the Ranking table. */
export function armColoursOf(arms: readonly string[]): Record<string, string> {
  return Object.fromEntries(arms.map((arm, index) => [arm, `var(--chart-arm-${(index % ARM_PALETTE_SIZE) + 1})`]));
}
