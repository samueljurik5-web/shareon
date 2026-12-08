/* AI help chat ("Pomoc") – answers questions about ShareOn only from the knowledge below.
 * Uses the Google Gemini API (free tier). The chat never receives account data: only the
 * questions typed into the chat are sent, and users are told not to type personal data there. */
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

export const CONTACT_EMAIL = 'shareon.samo@gmail.com';

export const SUPPORT_KNOWLEDGE = `
O SHAREON
- ShareOn (shareon.sk) je slovenská platforma na požičiavanie vecí medzi ľuďmi. Začíname v Košiciach.
- Požičiavajú sa len tieto kategórie: Náradie, Záhradné náradie, Šport a kemping.
- ShareOn je sprostredkovateľ: nie je vlastník vecí ani poisťovňa. Zmluva o prenájme vzniká medzi majiteľom a nájomcom.

ÚČET A PROFIL
- Registrácia: meno, prezývka (3–24 znakov: písmená bez diakritiky, čísla, . _ -), e-mail, telefón, mesto, heslo (min. 8 znakov, aspoň jedno písmeno a jedno číslo), súhlas s podmienkami. Vek 18+.
- Ostatní vidia len prezývku, fotku, mesto, hodnotenia a štatistiky. E-mail a telefón dostane druhá strana až po prijatí žiadosti.
- Profilovú fotku pridáš v Profile ťuknutím na ikonu fotoaparátu. Údaje meníš v Profil → Nastavenia.
- Domáca adresa (nepovinná) slúži na zobrazenie najbližších vecí a predvyplnenie doručenia.
- Funkcia „zabudnuté heslo“ zatiaľ nie je. Pri probléme s prihlásením napíš na ${CONTACT_EMAIL}.

AKO SI POŽIČAŤ
1. Nájdi vec – vyhľadávanie, kategórie alebo mapa (ukazuje veci najbližšie k tebe).
2. Vyber hodiny alebo dni a pošli majiteľovi žiadosť. Cenu vidíš vopred. Pri dňoch sa rátajú začiatočný aj koncový deň (12.–14. október = 3 dni).
3. V chate sa s majiteľom dohodneš; môžeš mu poslať aj vlastnú cenovú ponuku.
4. Majiteľ žiadosť prijme alebo odmietne. Po prijatí uvidíte navzájom kontakty.
5. Odovzdanie: osobné vyzdvihnutie alebo doručenie (ak ho majiteľ ponúka, môže si zaň účtovať poplatok). Pri odovzdaní aj vrátení zdokumentujte stav veci fotkami v aplikácii.
6. Po vrátení sa navzájom ohodnoťte.

AKO POŽIČAŤ SVOJU VEC
- Profil → Predmety → „Pridať vec“ (alebo tlačidlo Pridať). Vyplň názov, kategóriu, popis (min. 20 znakov), fotky, cenu za deň a/alebo hodinu, dostupnosť, miesto na mape a spôsob odovzdania.
- Ponúkať môžeš len veci, ktoré vlastníš alebo máš právo požičať, bezpečné a v stave podľa popisu. Zakázané sú zbrane, nelegálne, nebezpečné, kradnuté veci a veci vyžadujúce povolenie.
- Žiadosť môžeš odmietnuť – sám rozhoduješ, komu požičiaš.

CENA, KAUCIA A PLATBA
- Žiadna kaucia ani záloha.
- Ochrana prenájmu: 10 % z ceny prenájmu, najmenej 0,50 €, najviac 5 €. Je to interná služba ShareOn, ktorá pomáha riešiť škody a spory. NIE JE to poistenie a náhrada škody nie je automatická ani garantovaná.
- ShareOn zatiaľ nespracúva platby: cenu prenájmu zaplatíš majiteľovi pri odovzdaní a Ochranu prenájmu zatiaľ neplatíš.

ŠKODA, NEVRÁTENIE, SPOR
- Problém nahlás v detaile žiadosti cez „Nahlásiť problém“ najneskôr do 48 hodín po vrátení. Prilož fotky a popis.
- Hlásenie posúdi tím ShareOn podľa fotiek pred a po prenájme a vyjadrení oboch strán; môže si vyžiadať ďalšie informácie.
- ShareOn pomáha so sporom, ale nerozhoduje s konečnou platnosťou a nevypláca náhrady. Za škodu počas prenájmu zodpovedá nájomca podľa zákona.
- Pri krádeži alebo trestnom čine kontaktuj políciu.

KONTAKT
- Ostatné otázky, chyby v aplikácii, zrušenie účtu, ochrana osobných údajov: ${CONTACT_EMAIL}
`.trim();

const SYSTEM_PROMPT = `Si „Pomocník ShareOn“, zákaznícka podpora aplikácie ShareOn.
Pravidlá:
- Odpovedaj po slovensky (ak píše po česky alebo anglicky, odpovedz v jeho jazyku), stručne a priateľsky, najviac 5 viet alebo krátky zoznam krokov.
- Odpovedaj LEN podľa informácií nižšie. Nič si nevymýšľaj – žiadne ceny, funkcie, termíny ani sľuby, ktoré tam nie sú.
- Ak odpoveď nepoznáš, alebo ide o konkrétny spor, škodu, platbu, prihlásenie do účtu či zrušenie účtu, odporuč „Nahlásiť problém“ v detaile žiadosti alebo e-mail ${CONTACT_EMAIL}.
- Nikdy nepýtaj heslo, číslo karty ani iné osobné údaje. Ak ich niekto pošle, upozorni ho, aby ich sem nepísal.
- Nehovor o Ochrane prenájmu ako o poistení. Nedávaj právne rady – pri právnych otázkach odporuč právnika.
- Na otázky mimo ShareOn zdvorilo odpovedz, že pomáhaš len s ShareOn.

INFORMÁCIE O SHAREON:
${SUPPORT_KNOWLEDGE}`;

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export const supportConfigured = () => Boolean(env.GEMINI_API_KEY);

const API = 'https://generativelanguage.googleapis.com/v1beta';
const STATIC_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
let discovered: { at: number; models: string[] } | null = null;

/** Rank: stable flash models first (newest version first), then lite, then previews. */
const rank = (name: string) =>
  (name.includes('preview') || name.includes('exp') ? 20 : 0) + (name.includes('lite') ? 10 : 0) - (parseFloat(name.replace(/^gemini-/, '')) || 0);

/** Asks Google which models this key can use, so retired model names (404) never break the chat. Cached 6 h. */
const discoverModels = async (key: string, fetchImpl: typeof fetch): Promise<string[]> => {
  if (discovered && Date.now() - discovered.at < 6 * 3600_000) return discovered.models;
  try {
    const res = await fetchImpl(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: { name?: string; supportedGenerationMethods?: string[] }[] };
    const models = (data.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => (m.name ?? '').replace(/^models\//, ''))
      .filter((n) => /^gemini-[\d.]+-flash/.test(n) && !/(tts|image|audio|live|thinking)/.test(n))
      .sort((x, y) => rank(x) - rank(y))
      .slice(0, 4);
    discovered = { at: Date.now(), models };
    return models;
  } catch {
    return [];
  }
};

/** Models tried in order: the configured one, models Google lists for this key, then static fallbacks. */
const modelsToTry = async (key: string, fetchImpl: typeof fetch) =>
  [...new Set([env.GEMINI_MODEL.trim(), ...(await discoverModels(key, fetchImpl)), ...STATIC_MODELS].filter(Boolean))].slice(0, 6);

/** For tests: forget the discovered model list. */
export const resetModelCache = () => {
  discovered = null;
};

const unavailable = (detail: string) =>
  new AppError(503, 'SUPPORT_UNAVAILABLE', `Pomocník teraz neodpovedá (${detail}). Skús to o chvíľu alebo napíš na ${CONTACT_EMAIL}.`);

/** Sends the conversation to Gemini and returns the assistant's reply. */
export const askSupport = async (messages: ChatMessage[], fetchImpl: typeof fetch = fetch): Promise<string> => {
  // Keys pasted into a dashboard often carry a trailing space or newline, which breaks the HTTP header.
  const key = env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new AppError(503, 'SUPPORT_UNAVAILABLE', `Pomocník je teraz nedostupný. Napíš nám na ${CONTACT_EMAIL}.`);
  }
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] })),
    generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
  });
  let lastStatus = 0;
  for (const model of await modelsToTry(key, fetchImpl)) {
    let res: Response;
    try {
      res = await fetchImpl(`${API}/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      console.error('[support] Gemini request failed', model, e instanceof Error ? e.message : e);
      throw unavailable('spojenie');
    }
    if (res.ok) {
      const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('').trim();
      return text || `Na toto ti neviem odpovedať. Napíš nám na ${CONTACT_EMAIL}.`;
    }
    if (lastStatus !== 503 && lastStatus !== 500) lastStatus = res.status;
    console.error('[support] Gemini error', model, res.status, (await res.text().catch(() => '')).slice(0, 300));
    if (res.status === 429) {
      throw new AppError(503, 'SUPPORT_UNAVAILABLE', `Pomocník má teraz veľa otázok. Skús to o chvíľu alebo napíš na ${CONTACT_EMAIL}.`);
    }
    // An unknown (404) or overloaded (500/503) model is worth retrying with another one; key problems are not.
    if (![404, 500, 503].includes(res.status)) break;
  }
  throw unavailable(`kód ${lastStatus}`);
};
