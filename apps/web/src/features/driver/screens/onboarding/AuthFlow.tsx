import { useState } from 'react';
import { CodeStep } from './CodeStep';
import { PhoneStep, type CodeRequest } from './PhoneStep';

/** Вход: номер телефона → код из SMS. Номер не теряется, если вернуться исправить его. */
export function AuthFlow() {
  const [phoneInput, setPhoneInput] = useState({ value: '', foreign: false });
  const [request, setRequest] = useState<CodeRequest | null>(null);

  if (request === null) {
    return (
      <PhoneStep
        initialPhone={phoneInput}
        onCodeSent={(sent, input) => {
          setPhoneInput(input);
          setRequest(sent);
        }}
      />
    );
  }
  return <CodeStep request={request} onResent={setRequest} onBack={() => setRequest(null)} />;
}
