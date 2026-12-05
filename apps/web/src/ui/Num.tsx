import { useI18n } from "../i18n/I18n.tsx";

/**
 * A whole number that may be below zero, such as a score.
 * A number below zero has the true minus sign in front of its digits in
 * both languages. In Persian the sign would else jump to the other side,
 * so the number keeps its own direction.
 */
export function Num(props: { value: number }) {
  const { num } = useI18n();
  const text = num(props.value);
  return props.value < 0 ? <bdi dir="ltr">{text}</bdi> : <>{text}</>;
}
