/** Muse 正式文案（alerts-fg01.md §3，policy.harmony-amp）。不含 FG-01。 */

export const HARMONY_AMP_ALERT_CODE = 'policy.harmony-amp' as const;

/**
 * 偏大检查线：阈值待定，告警未启用。
 * 不要在 validateWuwaInput 里读取此值去触发 unusual 变体。
 */
export const HARMONY_AMP_CHECK_THRESHOLD: number | undefined = undefined;

export function formatHarmonyAmpWarning(
  kind: 'negative' | 'unusual' | 'nonfinite',
  p: { value: unknown; checkThreshold?: number },
): { level: 'warn'; code: typeof HARMONY_AMP_ALERT_CODE; message: string } {
  const value = String(p.value);
  const message =
    kind === 'negative'
      ? `谐度破坏增幅为 ${value}，公式没有负值这一支。这条加算按 0 计入最终伤害区。请改成 0 或正数。`
      : kind === 'unusual'
        ? `谐度破坏增幅为 ${value}，高于检查线 ${p.checkThreshold}。没有官方上限，计算未改这个值，终伤加算已按原值计入。请确认输入是否有误。`
        : `谐度破坏增幅不是有限数（${value}）。未生成集谐终伤加算，结果与未填该项时相同。请改成有限数字。`;
  return { level: 'warn', code: HARMONY_AMP_ALERT_CODE, message };
}
