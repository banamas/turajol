/**
 * Эмулятор кнопочного телефона (PRODUCT.md S-01): так водитель без смартфона записывается и сообщает
 * «еду / опаздываю / поломка» по SMS. Сообщение уходит на вход SMS сервера — тот же путь, что у GSM-модема,
 * ответ приходит событием `sms` и виден на «экране» телефона.
 */
import { endpoints, normalizePhone } from '@tz/shared';
import { Delete, Phone, Send } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useT, type TKey } from '@/lib/i18n';
import { useApiMutation, useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { useFormat } from '@/lib/useFormat';
import { Card, CardHeader, cn } from '@/ui';
import { buildThread, type PendingExchange } from './smsThread';

/** Демо-водитель из начальных данных сервера (seed/fleet.ts, DEMO_DRIVER_PHONE). */
const DEMO_DRIVER_PHONE = '+77000000001';

/** Быстрые команды: текст SMS и подпись — из словаря, чтобы на казахском были казахские слова. */
const QUICK_COMMANDS: ReadonlyArray<{ text: TKey; label: TKey }> = [
  { text: 'demo.sms.commands.go.text', label: 'demo.sms.commands.go.label' },
  { text: 'demo.sms.commands.late.text', label: 'demo.sms.commands.late.label' },
  { text: 'demo.sms.commands.breakdown.text', label: 'demo.sms.commands.breakdown.label' },
  { text: 'demo.sms.commands.status.text', label: 'demo.sms.commands.status.label' },
  { text: 'demo.sms.commands.cancel.text', label: 'demo.sms.commands.cancel.label' },
  { text: 'demo.sms.commands.help.text', label: 'demo.sms.commands.help.label' },
  { text: 'demo.sms.commands.book.text', label: 'demo.sms.commands.book.label' },
  { text: 'demo.sms.commands.resting.text', label: 'demo.sms.commands.resting.label' },
];

/** Предел длины SMS-команды по контракту smsInbound. */
const MAX_TEXT = 480;

function useSmsJournal(phone: string | null) {
  return useApiQuery(
    [...qk.sms, phone],
    (api, signal) => api(endpoints.smsList, { query: { phone: phone ?? undefined }, signal }),
    { enabled: phone !== null },
  );
}

function PhoneScreen({ phone, pending }: { phone: string | null; pending: readonly PendingExchange[] }) {
  const t = useT();
  const f = useFormat();
  const journal = useSmsJournal(phone);
  const thread = buildThread(journal.data ?? [], pending, journal.dataUpdatedAt);
  const screenRef = useRef<HTMLDivElement>(null);
  // Прокручиваем только «экран» телефона: scrollIntoView крутил бы и всю страницу пульта —
  // пульт открывался прокрученным вниз, а каждая новая SMS дёргала экран ведущего.
  useEffect(() => {
    const screen = screenRef.current;
    if (screen) screen.scrollTop = screen.scrollHeight;
  }, [thread.length]);

  return (
    <div
      ref={screenRef}
      role="log"
      aria-live="polite"
      aria-label={t('demo.sms.screen')}
      className="h-64 overflow-y-auto rounded-lg border-4 border-[#0f1712] bg-[#c3d4b0] p-2 font-mono text-[13px] leading-snug text-[#17240f] shadow-inner"
    >
      {thread.length === 0 ? (
        <p className="p-2 text-center opacity-70">{phone ? t('demo.sms.empty') : t('demo.sms.noPhone')}</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {thread.map((item) => (
            <li
              key={item.key}
              className={cn(
                'max-w-[85%] rounded px-2 py-1',
                item.from === 'mine' ? 'self-end bg-[#a9bf93]' : 'self-start bg-[#d6e3c7]',
              )}
            >
              <span className="block text-[10px] font-bold uppercase opacity-70">
                {item.from === 'mine' ? t('demo.sms.me') : t('demo.sms.plant')}
                {item.at !== null ? ` · ${f.time(item.at)}` : ` · ${t('demo.sms.sending')}`}
              </span>
              <span className="whitespace-pre-wrap break-words">{item.text}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function SmsPhone() {
  const t = useT();
  const phoneId = useId();
  const textId = useId();
  const [phoneInput, setPhoneInput] = useState(DEMO_DRIVER_PHONE);
  const [text, setText] = useState('');
  const [pending, setPending] = useState<readonly PendingExchange[]>([]);
  const nextId = useRef(1);
  const phone = normalizePhone(phoneInput);

  const send = useApiMutation(
    async (api, input: { phone: string; text: string; exchangeId: number }) => {
      const { reply } = await api(endpoints.smsInbound, { body: { phone: input.phone, text: input.text } });
      return { reply, exchangeId: input.exchangeId };
    },
    {
      invalidate: [qk.sms],
      onSuccess: ({ reply, exchangeId }) =>
        setPending((items) => items.map((item) => (item.id === exchangeId ? { ...item, reply } : item))),
    },
  );

  const submit = (message: string) => {
    const body = message.trim().slice(0, MAX_TEXT);
    if (!phone || !body) return;
    const exchangeId = nextId.current++;
    setPending((items) => [
      ...items.slice(-4),
      { id: exchangeId, text: body, reply: null, sentAt: Date.now() },
    ]);
    send.mutate({ phone, text: body, exchangeId });
    setText('');
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit(text);
  };

  return (
    <Card as="section" aria-labelledby="demo-sms-title">
      <CardHeader
        icon={<Phone aria-hidden="true" />}
        title={<span id="demo-sms-title">{t('demo.sms.title')}</span>}
        subtitle={t('demo.sms.subtitle')}
      />
      <form
        onSubmit={handleSubmit}
        className="mx-auto flex w-full max-w-sm flex-col gap-3 rounded-[2rem] bg-[#1f2933] p-4 shadow-raised"
      >
        <div aria-hidden="true" className="mx-auto h-1.5 w-16 rounded-full bg-black/60" />
        <label htmlFor={phoneId} className="sr-only">
          {t('demo.sms.phone')}
        </label>
        <input
          id={phoneId}
          value={phoneInput}
          onChange={(event) => setPhoneInput(event.target.value)}
          inputMode="tel"
          autoComplete="off"
          aria-invalid={phone === null}
          className={cn(
            'h-10 rounded-md bg-[#0f1712] px-3 text-center font-mono text-lg text-[#c3d4b0] outline-none ring-2',
            phone === null ? 'ring-danger' : 'ring-transparent focus:ring-amber',
          )}
        />
        {phone === null && <p className="text-center text-xs text-[#fca5a5]">{t('demo.sms.invalidPhone')}</p>}
        <PhoneScreen phone={phone} pending={pending} />
        <label htmlFor={textId} className="sr-only">
          {t('demo.sms.text')}
        </label>
        <textarea
          id={textId}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit(text);
            }
          }}
          rows={2}
          maxLength={MAX_TEXT}
          placeholder={t('demo.sms.placeholder')}
          className="resize-none rounded-md bg-[#0f1712] px-3 py-2 font-mono text-[#c3d4b0] placeholder:text-[#c3d4b0]/50 focus:outline-2 focus:outline-amber"
        />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setText('')}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[#b91c1c] font-bold text-white hover:brightness-110"
          >
            <Delete aria-hidden="true" className="size-5" />
            {t('demo.sms.clear')}
          </button>
          <button
            type="submit"
            disabled={!phone || !text.trim() || send.isPending}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[#15803d] font-bold text-white hover:brightness-110 disabled:opacity-50"
          >
            <Send aria-hidden="true" className="size-5" />
            {t('demo.sms.send')}
          </button>
        </div>
        <div role="group" aria-label={t('demo.sms.quick')} className="grid grid-cols-2 gap-2">
          {QUICK_COMMANDS.map((command) => (
            <button
              key={command.text}
              type="button"
              disabled={!phone || send.isPending}
              onClick={() => submit(t(command.text))}
              className="flex flex-col items-start rounded-xl bg-[#334155] px-3 py-2 text-left text-white hover:bg-[#3f4f66] disabled:opacity-50"
            >
              <span className="font-mono text-base font-bold">{t(command.text)}</span>
              <span className="text-xs text-white/70">{t(command.label)}</span>
            </button>
          ))}
        </div>
      </form>
    </Card>
  );
}
