import type { RegistrationMode } from '@/lib/auth';
import { HOUSE_LIST_CAP, type FeedResult, type NewsData, type ResilienceData, type SpaceWeatherData } from '@/lib/feeds';
import Script from 'next/script';
import AuthPanel from './AuthPanel';
import { denver } from './denver';
import { COPY, gateLine, langDir, type Lang, type Scheme, type Size, type View } from './houseCopy';
import Prefs from './Prefs';
import ProvenanceBadge from './ProvenanceBadge';

/** Sky News, “Watch Sky News live”. Loaded only after Picture opens. */
const SKY_LIVE = '53SxFKpbKDE';

function scale(n: number | null, text: string | null): string {
  if (n === null) return '—';
  return text ? `${n} ${text}` : String(n);
}

export default function House({
  registrationMode,
  signedIn,
  scheme,
  lang,
  size,
  view,
  ground,
  space,
  wires,
}: {
  registrationMode: RegistrationMode;
  signedIn: boolean;
  scheme: Scheme;
  lang: Lang;
  size: Size;
  view: View;
  ground: FeedResult<ResilienceData>;
  space: FeedResult<SpaceWeatherData>;
  wires: FeedResult<NewsData>;
}) {
  const copy = COPY[lang];
  const sw = space.data;
  const hazards = ground.data.items.slice(0, HOUSE_LIST_CAP);
  const headlines = wires.data.items.slice(0, HOUSE_LIST_CAP);

  return (
    <div className="site" data-scheme={scheme} data-size={size} data-view={view} lang={lang} dir={langDir(lang)}>
      <a className="site-skip" href="#seat">
        {copy.skip}
      </a>
      <header className="site-bar">
        <a className="site-brand" href="#situation">
          Cave
        </a>
        <details className="site-drop" id="menu">
          <summary>{copy.menu}</summary>
          <div className="site-drop-panel">
            <Prefs scheme={scheme} lang={lang} size={size} view={view} copy={copy} />
            <details className="site-sub" id="limits">
              <summary>{copy.limits}</summary>
              <ul>
                {copy.limitsBody.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </details>
          </div>
        </details>
        <details className="site-drop" id="situation-menu">
          <summary>{copy.situation}</summary>
          <div className="site-drop-panel">
            <p>{copy.situationLegend}</p>
          </div>
        </details>
        <details className="site-drop site-drop-picture site-hatch-live" id="picture">
          <summary>{copy.picture}</summary>
          <div className="site-drop-panel">
            <p>{copy.pictureTitle}</p>
            <p>{copy.pictureBody}</p>
            <div className="site-live-frame" />
          </div>
        </details>
        <details className="site-drop" id="record">
          <summary>{copy.record}</summary>
          <div className="site-drop-panel">
            <details className="site-sub" id="archive">
              <summary>{copy.archive}</summary>
              <p>{copy.archiveBody}</p>
              <p><a href={signedIn ? '/dashboard/tape' : '#seat'}>{signedIn ? copy.openRoom : copy.openSeat}</a></p>
            </details>
            <details className="site-sub" id="entries">
              <summary>{copy.entries}</summary>
              <p>{copy.entriesBody}</p>
              <p><a href={signedIn ? '/dashboard/prints' : '#seat'}>{signedIn ? copy.openRoom : copy.openSeat}</a></p>
            </details>
            <details className="site-sub" id="file">
              <summary>{copy.file}</summary>
              <p>{copy.fileBody}</p>
              <p><a href={signedIn ? '/dashboard/desk' : '#seat'}>{signedIn ? copy.openRoom : copy.openSeat}</a></p>
            </details>
            <details className="site-sub" id="book">
              <summary>{copy.book}</summary>
              <p>{copy.bookBody}</p>
              <p><a href={signedIn ? '/dashboard/venture' : '#seat'}>{signedIn ? copy.openRoom : copy.openSeat}</a></p>
            </details>
            <details className="site-sub" id="sanctuary">
              <summary>{copy.sanctuary}</summary>
              <p>{copy.sanctuaryBody}</p>
              <p><a href={signedIn ? '/dashboard/sanctuary' : '#seat'}>{signedIn ? copy.openRoom : copy.openSeat}</a></p>
            </details>
          </div>
        </details>
        <details className="site-drop" id="seat">
          <summary>{copy.seat}</summary>
          <div className="site-drop-panel">
            <p>{copy.seatBody}</p>
            <p>{gateLine(registrationMode, lang)}</p>
            {signedIn ? null : <AuthPanel registrationMode={registrationMode} />}
          </div>
        </details>
        <a className="site-enter" href={signedIn ? '/dashboard' : '#seat'}>
          {signedIn ? copy.terminal : copy.enter}
        </a>
      </header>

      <main id="situation">
        <p className="site-mast">
          <strong>{copy.mast}</strong>
          <span>{copy.mastLine}</span>
        </p>

        <section className="site-board-lite" aria-label={copy.situation}>
          <div className="site-row">
            <h2>{copy.hands}</h2>
            <p className="site-span">{copy.handsLead}</p>
          </div>
          <ul className="site-comms">
            <li>{copy.handSourceLabel}. {copy.handSource}</li>
            <li>{copy.handCaveLabel}. {copy.handCave}</li>
            <li>{copy.handYouLabel}. {copy.handYou}</li>
          </ul>

          <div className="site-row">
            <h2>{copy.ground} · {copy.sky}</h2>
            <ProvenanceBadge status={ground.status} source={ground.source} asOf={denver(ground.asOf)} />
            <p>
              {ground.status === 'OFFLINE'
                ? copy.offline
                : `USGS ${ground.data.counts.quakes} · NWS Utah ${ground.data.counts.utahAlerts} · US severe ${ground.data.counts.nationalSevere}`}
            </p>
          </div>
          {ground.status !== 'OFFLINE' && hazards.length === 0 ? (
            <p className="site-empty">{copy.emptyGround}</p>
          ) : (
            <ul className="site-feed">
              {hazards.map((item) => (
                <li key={item.id}>
                  <span>{item.severityLabel}</span>
                  <a href={item.link} target="_blank" rel="noopener noreferrer">
                    {item.title}
                  </a>
                  <span>
                    {item.source} · {denver(item.time)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="site-row">
            <h2>{copy.space}</h2>
            <ProvenanceBadge status={space.status} source={space.source} asOf={denver(space.asOf)} />
            <p>
              {space.status === 'OFFLINE'
                ? copy.offline
                : `R ${scale(sw.radio, sw.radioText)} · S ${scale(sw.solar, sw.solarText)} · G ${scale(sw.geomagnetic, sw.geomagneticText)} · Kp ${sw.kp === null ? '—' : sw.kp}`}
            </p>
          </div>
          {space.status !== 'OFFLINE' ? (
            <p className="site-note">
              {copy.spaceNote}
              {sw.forecastGeomagnetic !== null
                ? ` ${copy.forecast} G ${sw.forecastGeomagnetic}${sw.forecastText ? ` ${sw.forecastText}` : ''}${sw.forecastDate ? ` · ${sw.forecastDate}` : ''}.`
                : ''}
              {sw.alertLine
                ? ` ${copy.latest}: ${sw.alertCode ?? '—'} · ${denver(sw.alertIssued)} · ${sw.alertLine}`
                : ''}
            </p>
          ) : null}

          <div className="site-row">
            <h2>{copy.wires}</h2>
            <ProvenanceBadge status={wires.status} source={wires.source} asOf={denver(wires.asOf)} />
            <p>{wires.status === 'OFFLINE' ? copy.offline : copy.wiresNote}</p>
          </div>
          <ul className="site-feed">
            {headlines.map((item) => (
              <li key={item.link}>
                <span>{item.source}</span>
                <a href={item.link} target="_blank" rel="noopener noreferrer">
                  {item.title}
                </a>
                <span>{denver(item.publishedAt)}</span>
              </li>
            ))}
          </ul>

        </section>

        <footer className="site-legal">
          <p>{copy.rights}</p>
          <p>{copy.imprint}</p>
        </footer>
      </main>
      <Script id="cave-hatches" strategy="afterInteractive">
        {`(function () {
          var video = ${JSON.stringify(SKY_LIVE)};
          var hatch = document.querySelector("details.site-hatch-live");
          if (hatch) {
            var mount = function () {
              var frame = hatch.querySelector(".site-live-frame");
              if (!frame) return;
              if (hatch.open) {
                if (!frame.querySelector("iframe")) {
                  var iframe = document.createElement("iframe");
                  iframe.src = "https://www.youtube-nocookie.com/embed/" + video + "?autoplay=1&mute=1&rel=0&playsinline=1";
                  iframe.title = "Sky News live";
                  iframe.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
                  iframe.referrerPolicy = "strict-origin-when-cross-origin";
                  iframe.setAttribute("allowfullscreen", "");
                  frame.appendChild(iframe);
                }
              } else {
                frame.replaceChildren();
              }
            };
            hatch.addEventListener("toggle", mount);
          }
          document.querySelectorAll("details.site-drop").forEach(function (drop) {
            drop.addEventListener("toggle", function () {
              if (!drop.open) return;
              document.querySelectorAll("details.site-drop").forEach(function (other) {
                if (other !== drop) other.open = false;
              });
            });
          });
          var openHash = function () {
            var id = location.hash.replace("#", "");
            if (!id) return;
            var el = document.getElementById(id);
            if (!el) return;
            var node = el;
            while (node) {
              if (node.tagName === "DETAILS") node.open = true;
              node = node.parentElement;
            }
          };
          openHash();
          window.addEventListener("hashchange", openHash);
          document.querySelectorAll('a[href^="#"]').forEach(function (a) {
            a.addEventListener("click", function () { setTimeout(openHash, 0); });
          });
        })();`}
      </Script>
    </div>
  );
}
