'use client';

import { LANGS, langDir, type HouseCopy, type Lang, type Scheme, type Size, type View } from './houseCopy';

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

function apply(name: string, value: string) {
  writeCookie(name, value);
  const root = document.documentElement;
  const site = document.querySelector('.site');
  if (name === 'cave_scheme') {
    root.dataset.scheme = value;
    site?.setAttribute('data-scheme', value);
  } else if (name === 'cave_size') {
    root.dataset.size = value;
    site?.setAttribute('data-size', value);
  } else if (name === 'cave_view') {
    root.dataset.view = value;
    site?.setAttribute('data-view', value);
  } else if (name === 'cave_lang') {
    root.lang = value;
    root.dir = langDir(value as Lang);
    location.reload();
  }
}

export default function Prefs({
  scheme,
  lang,
  size,
  view,
  copy,
}: {
  scheme: Scheme;
  lang: Lang;
  size: Size;
  view: View;
  copy: HouseCopy;
}) {
  return (
    <div className="site-settings">
      <p className="site-settings-k">{copy.settings}</p>
      <label>
        {copy.scheme}
        <select aria-label={copy.scheme} defaultValue={scheme} onChange={(event) => apply('cave_scheme', event.target.value)}>
          <option value="corporate">{copy.corporate}</option>
          <option value="light">{copy.light}</option>
          <option value="dark">{copy.dark}</option>
          <option value="night">{copy.night}</option>
          <option value="field">{copy.field}</option>
          <option value="contrast">{copy.contrast}</option>
        </select>
      </label>
      <label>
        {copy.size}
        <select aria-label={copy.size} defaultValue={size} onChange={(event) => apply('cave_size', event.target.value)}>
          <option value="small">{copy.sizeSmall}</option>
          <option value="regular">{copy.sizeRegular}</option>
          <option value="large">{copy.sizeLarge}</option>
        </select>
      </label>
      <label>
        {copy.view}
        <select aria-label={copy.view} defaultValue={view} onChange={(event) => apply('cave_view', event.target.value)}>
          <option value="board">{copy.viewBoard}</option>
          <option value="list">{copy.viewList}</option>
          <option value="reading">{copy.viewReading}</option>
        </select>
      </label>
      <label>
        {copy.language}
        <select aria-label={copy.language} defaultValue={lang} onChange={(event) => apply('cave_lang', event.target.value)}>
          {LANGS.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
