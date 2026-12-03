// Open choices of the input-controls design (its section 8), gathered in one place so each
// can be changed with one edit. Q8 (a lone harmony value only notes in the deck, never in the
// result list) and Q9 (the random-conditions action never fills tier or harmony) are plain
// behaviour with nothing to switch. They follow the design's recommendations; the user has not
// yet confirmed them. Nothing here is an official limit of any game.

export interface InputConfig {
  /** Q1: select the first table row for the enemy tier automatically. Off: the user must choose. */
  autoSelectTier: boolean;
  /** Q2: print the base value of each row in the tier options. Off by default. */
  showTierBase: boolean;
  /** Q3: show the harmony pair for every build. Off would hide it until a value is stored. */
  harmonyAlwaysShown: boolean;
  /** Q4/Q5: soft "unusual range" warnings. Off by default; thresholds stay unset until proposed. */
  unusualWarning: { enabled: boolean; ampAbove?: number; respondersAbove?: number };
  /** Q4/Q5: range of the +/- buttons only. Stored values outside it are kept untouched. */
  ampButtonRange: { min: number; max: number };
  respondersButtonRange: { min: number; max: number };
  /** Q6: step of the amp buttons. */
  ampStep: number;
}

export const INPUT_CONFIG: InputConfig = {
  autoSelectTier: false,
  showTierBase: false,
  harmonyAlwaysShown: true,
  unusualWarning: { enabled: false },
  ampButtonRange: { min: -50, max: 300 },
  respondersButtonRange: { min: 0, max: 8 },
  ampStep: 1,
};
