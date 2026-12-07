/**
 * Текст с подставленным значением, которое нельзя рвать переносом строки. «Записаться: 11:00–11:30»
 * на экране 375 px переносился как «11:00– / 11:30». Шаблон переводится как обычно (порядок слов
 * в казахском другой: «{window} уақытына ауыстыру»), а значение встаёт неразрывным куском —
 * перенос возможен только между словами вокруг него.
 */
const MARK = '\u0000';

export interface UnbrokenParamProps {
  /** Перевод с подставленным значением, например (window) => t('driver.booking.submit', { window }). */
  render: (value: string) => string;
  value: string;
}

export function UnbrokenParam({ render, value }: UnbrokenParamProps) {
  const parts = render(MARK).split(MARK);
  if (parts.length !== 2) return <>{render(value)}</>;
  return (
    <span>
      {parts[0]}
      <span className="whitespace-nowrap">{value}</span>
      {parts[1]}
    </span>
  );
}
