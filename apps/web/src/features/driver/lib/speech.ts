/**
 * Голосовое объявление (speechSynthesis): глаза водителя остаются на дороге.
 * Казахского голоса нет на многих бюджетных телефонах — тогда фразу произносим по-русски:
 * так её поймёт почти любой водитель, а казахский текст русским голосом звучал бы невнятно.
 */
import type { Lang } from '@tz/shared';

const SPEECH_LOCALE: Readonly<Record<Lang, string>> = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-US' };

function synth(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
}

function voiceFor(lang: Lang): SpeechSynthesisVoice | null {
  const prefix = lang.toLowerCase();
  return (
    synth()
      ?.getVoices()
      .find((voice) => voice.lang.toLowerCase().startsWith(prefix)) ?? null
  );
}

/** На каком языке говорить: выбранный водителем, если для него есть голос, иначе русский. */
export function speechLang(lang: Lang): Lang {
  return lang === 'kk' && voiceFor('kk') === null ? 'ru' : lang;
}

/** Произнести фразу на языке lang (язык уже выбран через speechLang). */
export function speak(text: string, lang: Lang): void {
  const speech = synth();
  if (!speech) return;
  speech.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = SPEECH_LOCALE[lang];
  const voice = voiceFor(lang);
  if (voice) utterance.voice = voice;
  // Чуть медленнее обычного: шум кабины, возраст, неродной язык.
  utterance.rate = 0.92;
  speech.speak(utterance);
}

export function stopSpeaking(): void {
  synth()?.cancel();
}
