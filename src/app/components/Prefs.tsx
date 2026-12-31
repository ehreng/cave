'use client';

import type { HouseCopy, Lang, Scheme } from './houseCopy';

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

export default function Prefs({
  scheme,
  lang,
  copy,
}: {
  scheme: Scheme;
  lang: Lang;
  copy: HouseCopy;
}) {
  return (
    <div className="site-settings">
      <p className="site-settings-k">{copy.settings}</p>
      <label>
        {copy.scheme}
        <select
          aria-label={copy.scheme}
          defaultValue={scheme}
          onChange={(event) => {
            const next = event.target.value;
            writeCookie('cave_scheme', next);
            document.querySelector('.site')?.setAttribute('data-scheme', next);
          }}
        >
          <option value="corporate">{copy.corporate}</option>
          <option value="field">{copy.field}</option>
          <option value="night">{copy.night}</option>
        </select>
      </label>
      <label>
        {copy.language}
        <select
          aria-label={copy.language}
          defaultValue={lang}
          onChange={(event) => {
            writeCookie('cave_lang', event.target.value);
            location.reload();
          }}
        >
          <option value="en">{copy.english}</option>
          <option value="fr">{copy.french}</option>
        </select>
      </label>
    </div>
  );
}
