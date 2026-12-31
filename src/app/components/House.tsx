import type { RegistrationMode } from '@/lib/auth';
import Aperture from './Aperture';
import AuthPanel from './AuthPanel';
import LaneList from './LaneList';
import Link from 'next/link';

/**
 * The public house. One frame, signed out or read later at /prospectus.
 * Slots name their sources. They do not carry sample prices.
 */

const NAV = [
  ['instrument', 'Instrument'],
  ['tape', 'Tape'],
  ['prints', 'Prints'],
  ['desk', 'Desk'],
  ['seat', 'Seat'],
  ['refusals', 'Refusals'],
] as const;

const ROOMS = [
  {
    name: 'NOW',
    detail: 'Odds, wires, spots, the curve, the rail.',
    status: 'INSIDE',
    meta: 'Figures wait past the door.',
    href: '#instrument',
    action: 'Frame',
  },
  {
    name: 'MAP',
    detail: 'Quakes and weather, labeled on the panel.',
    status: 'INSIDE',
    meta: 'USGS and the weather service.',
    href: '#instrument',
    action: 'Frame',
  },
  {
    name: 'VENTURE',
    detail: 'Thesis, watchlist, cost basis.',
    status: 'YOU WRITE',
    meta: 'A live mark on the book is unavailable.',
    href: '#seat',
    action: 'Seat',
  },
  {
    name: 'BOTS',
    detail: 'A registry. Nothing runs until a lane is connected.',
    status: 'OFFLINE',
    meta: 'Zero connected.',
    href: '#refusals',
    action: 'Why',
  },
  {
    name: 'TAPE',
    detail: 'Pins of the board Cave had, dated, append-only.',
    status: 'INSIDE',
    meta: 'Four hundred, then the tape is full.',
    href: '#tape',
    action: 'Tape',
  },
  {
    name: 'PRINTS',
    detail: 'Wallet rows you type. Size. No score.',
    status: 'YOU TYPE',
    meta: 'Five hundred rows.',
    href: '#prints',
    action: 'Prints',
  },
  {
    name: 'DESK',
    detail: 'Case notes that stay on this server.',
    status: 'YOU WRITE',
    meta: 'Two hundred notes.',
    href: '#desk',
    action: 'Desk',
  },
] as const;

const ASSIGNMENTS = [
  {
    name: 'ODDS',
    detail: 'Polymarket Gamma · about once a minute',
    status: 'NO FIGURE',
    meta: 'Question, leading outcome, probability, volume. Six on the board.',
  },
  {
    name: 'NEWS',
    detail: 'BBC · NPR · Al Jazeera · about every five minutes',
    status: 'TEXT',
    meta: 'Headlines. Publisher images are not loaded.',
  },
  {
    name: 'RAIL',
    detail: 'USGS · NWS Utah · NWS Severe · about every five minutes',
    status: 'LABELED',
    meta: 'Quakes and weather alerts for the strip and the map.',
  },
  {
    name: 'SPOTS',
    detail: 'Coinbase · about once a minute',
    status: 'NO FIGURE',
    meta: 'BTC, ETH, and PAXG as a gold proxy.',
  },
  {
    name: 'CURVE',
    detail: 'US Treasury · about once an hour',
    status: 'NO FIGURE',
    meta: 'The par curve. The observation date stays beside the fetch time.',
  },
  {
    name: 'FRED',
    detail: 'FRED daily · about every six hours',
    status: 'NO FIGURE',
    meta: 'Brent DCOILBRENTEU, WTI DCOILWTICO, VIX VIXCLS.',
  },
  {
    name: 'MODEL',
    detail: 'Derived inside Cave, when those feeds are read',
    status: 'MODEL',
    meta: 'Divergences are arithmetic. They are not a print.',
  },
] as const;

const STATUS_CARDS = [
  ['LIVE', 'Fetched inside the last 15 seconds.'],
  ['CACHED', 'Still inside that feed’s own time limit.'],
  ['MODEL', 'Arithmetic inside Cave. Not a print.'],
  ['STALE', 'Older than the feed’s limit. The time stays on it.'],
  ['OFFLINE', 'The fetch failed. The panel says so.'],
  ['UNAVAILABLE', 'Cave will not invent the figure.'],
] as const;

const KEYS = [
  ['1–7', 'Rooms, when you are not typing in a field.'],
  ['⌘K', 'Open or close the palette. Ctrl-K does the same.'],
  ['/', 'Open the palette.'],
  ['Esc', 'Close it.'],
] as const;

export default function House({
  registrationMode,
  signedIn,
}: {
  registrationMode: RegistrationMode;
  signedIn: boolean;
}) {
  const gate =
    registrationMode === 'closed'
      ? 'Registration is closed. An existing passkey still opens the door.'
      : registrationMode === 'invite'
        ? 'A new seat needs an invite code. Signing in does not.'
        : 'Registration is open on this instance.';

  return (
    <div className="site">
      <a className="site-skip" href="#enter">
        Skip to the seat
      </a>
      <header className="site-bar">
        <a className="site-brand" href="#top">
          Cave
        </a>
        <nav className="site-nav" aria-label="House">
          {NAV.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </nav>
        <a className="site-enter" href="#enter">
          {signedIn ? 'Terminal' : 'Enter'}
        </a>
      </header>

      <main id="top">
        <section className="site-hero">
          <div className="site-hero-top">
          <div className="site-hero-copy">
            <p className="site-kicker">Nephelis · a private terminal</p>
            <h1>Cave</h1>
            <p className="site-lede">
              One instrument for a person who already reads the wires. The frame
              stays put. The slots fill with feeds that say where they came from,
              a tape of what those feeds said, wallet prints kept as size, and
              notes that do not leave the house.
            </p>
            <p className="site-meta">
              caveterminal.com · passkey · zero ads · zero third-party scripts · text first
            </p>
          </div>
          <Aperture />
          </div>
          <LaneList
            className="lane-band"
            label="Rooms"
            count="7 of 7 on this house"
            items={[...ROOMS]}
          />
        </section>

        <section id="instrument" className="site-chapter">
          <p className="site-index">01</p>
          <div>
            <h2>The frame does not shapeshift.</h2>
            <p>
              Cave does not rebuild itself from a guess about you. There is no
              behavior model and no tracker to feed one. You get this board.
              On a phone it stacks. Inside, you pin what you care about in
              Venture. The arrangement of the house stays the house.
            </p>
            <div className="site-board" aria-label="Instrument slots, empty of figures">
              <article className="site-slot site-slot-odds">
                <header>
                  <span>Odds</span>
                  <span>Polymarket Gamma</span>
                </header>
                <p>Question, leading outcome, probability, volume. Six on the board.</p>
                <strong>—</strong>
                <footer>No figure on this page</footer>
              </article>
              <article className="site-slot site-slot-news">
                <header>
                  <span>News</span>
                  <span>BBC · NPR · Al Jazeera</span>
                </header>
                <p>Headlines as text. Publisher images are not loaded.</p>
                <strong>—</strong>
                <footer>Text only</footer>
              </article>
              <article className="site-slot site-slot-rail">
                <header>
                  <span>Rail</span>
                  <span>USGS · NWS Utah · NWS Severe</span>
                </header>
                <p>Quakes and weather alerts for the resilience strip and the map.</p>
                <strong>—</strong>
                <footer>Labeled on the panel</footer>
              </article>
              <article className="site-slot site-slot-markets">
                <header>
                  <span>Markets</span>
                  <span>Coinbase · Treasury · FRED</span>
                </header>
                <p>
                  BTC, ETH, and PAXG as a gold proxy. The par curve. Brent
                  DCOILBRENTEU, WTI DCOILWTICO, VIX VIXCLS. Daily series show
                  their observation date beside the fetch time.
                </p>
                <strong>—</strong>
                <footer>No figure on this page</footer>
              </article>
              <article className="site-slot site-slot-map">
                <header>
                  <span>Model</span>
                  <span>Derived inside Cave</span>
                </header>
                <p>
                  Divergences are arithmetic on those feeds. They wear a MODEL
                  label. They are not a print.
                </p>
                <strong>MODEL</strong>
                <footer>Inference stays marked</footer>
              </article>
            </div>
            <LaneList
              label="Assignments"
              count="7 of 7 named. No figure on this page."
              items={[...ASSIGNMENTS]}
            />
            <ul className="site-cards">
              {STATUS_CARDS.map(([status, line]) => (
                <li key={status}>
                  <strong>{status}</strong>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <p className="site-note">
              Every value inside carries one of those words, a source, and a
              time. An empty panel says it is empty. A failed fetch says
              OFFLINE. A cached row does not dress up as live.
            </p>
          </div>
        </section>

        <section id="tape" className="site-chapter">
          <p className="site-index">02</p>
          <div>
            <h2>A tape of the board you actually had.</h2>
            <p>
              Feeds move and then they are gone. Tape is the dated copy. You
              pin the board. Cave stores the odds, the headlines, and the three
              spot quotes it had at that moment, with the status each feed
              carried. Sparklines are left off the pin. Overflow headlines are
              counted, not copied. A pin is not edited. Four hundred pins, then
              the tape is full and you export it.
            </p>
            <table className="site-table">
              <caption>What a pin keeps</caption>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Meaning</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>pinned at</td>
                  <td>When Cave wrote the row. America/Denver on the desk.</td>
                </tr>
                <tr>
                  <td>status · source · as of</td>
                  <td>Copied from the feed result. Not upgraded later.</td>
                </tr>
                <tr>
                  <td>odds</td>
                  <td>Up to six markets: question, outcome, probability, volume.</td>
                </tr>
                <tr>
                  <td>news</td>
                  <td>Primary headlines as text, plus a count of what did not fit.</td>
                </tr>
                <tr>
                  <td>spots</td>
                  <td>BTC, ETH, PAXG. Price and the computed day change, if the feed had one.</td>
                </tr>
              </tbody>
            </table>
            <p className="site-note">This page has no specimen pin. A blank tape says it is blank.</p>
          </div>
        </section>

        <section id="prints" className="site-chapter">
          <p className="site-index">03</p>
          <div>
            <h2>Size, not a score.</h2>
            <p>
              A wallet print is a row you type because you saw it. Label, market,
              side, the number, the unit, and when you saw it. Cave stores that
              and the time it wrote the row. It does not grade the wallet, rank
              the trade, or call anyone smart. There is no column for a score,
              so one cannot appear by accident.
            </p>
            <table className="site-table">
              <caption>A print, and the label it wears</caption>
              <thead>
                <tr>
                  <th>Column</th>
                  <th>Who it belongs to</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Label · market · side</td>
                  <td>USER. Your words.</td>
                </tr>
                <tr>
                  <td>Size · unit</td>
                  <td>USER. USDC or shares, the digits you entered.</td>
                </tr>
                <tr>
                  <td>Observed</td>
                  <td>USER. The clock you set, kept as an instant.</td>
                </tr>
                <tr>
                  <td>Stored</td>
                  <td>Cave. When the row landed on the server.</td>
                </tr>
                <tr>
                  <td>Score</td>
                  <td>Absent.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section id="desk" className="site-chapter">
          <p className="site-index">04</p>
          <div>
            <h2>Notes that stay here.</h2>
            <p>
              A case note is a title and a body on Cave’s server, tied to your
              passkey. It is in your export. It is not a model call and it is
              not sent anywhere to be summarized. Two hundred notes. Delete is
              audited. The desk starts empty, and empty is an acceptable state.
            </p>
            <dl className="site-spec">
              <div>
                <dt>Where</dt>
                <dd>This server. Postgres when the house is configured for it. Your passkey is the scope.</dd>
              </div>
              <div>
                <dt>What leaves</dt>
                <dd>The export you download. Field by field. Credentials never ride along.</dd>
              </div>
              <div>
                <dt>What does not happen</dt>
                <dd>No shared notebook. No comment from a model. No one else’s notes in your list.</dd>
              </div>
            </dl>
          </div>
        </section>

        <section id="seat" className="site-chapter">
          <p className="site-index">05</p>
          <div>
            <h2>One seat. Personal use.</h2>
            <p>
              A passkey opens Cave. User verification stays required. There is
              no password and no customer API. The figures live on the other
              side of the door. A price is not printed on this page.
            </p>
            <ol className="site-steps">
              <li>A username, when this instance is taking new seats.</li>
              <li>A passkey on a device you hold. Face ID, Touch ID, Windows Hello, or a key.</li>
              <li>The terminal. Seven rooms.</li>
            </ol>
            <dl className="site-keys">
              {KEYS.map(([key, line]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{line}</dd>
                </div>
              ))}
            </dl>
            <p>{gate}</p>
            <p>
              There is no account recovery. After you are in, add a second
              passkey from another device if you want a way back. Sessions are
              not revoked from a list yet. That limit is on the house, and it
              is stated here so the seat is not sold as something it is not.
            </p>
            <p className="site-note">
              Venture positions keep the cost you entered. A live mark on that
              book is UNAVAILABLE. PAXG is a tokenized-gold proxy, and the
              terminal says so wherever it appears.
            </p>
          </div>
        </section>

        <section id="refusals" className="site-chapter">
          <p className="site-index">06</p>
          <div>
            <h2>The house keeps a short list of no.</h2>
            <ul className="site-refusals">
              <li>
                <strong>Ads and trackers</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>No third-party scripts. The browser talks to Cave.</span>
              </li>
              <li>
                <strong>Publisher pictures</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>News is text. An image from a wire is an address leak we do not take.</span>
              </li>
              <li>
                <strong>A private layout</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>The frame is the frame. Inferred chrome would need a model of you.</span>
              </li>
              <li>
                <strong>A wallet grade</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>Prints are size and time. A score is a product we are not shipping.</span>
              </li>
              <li>
                <strong>Flow, gamma, dark pools, congressional blotters</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>Not in this seat. Named here so a later page cannot imply them.</span>
              </li>
              <li>
                <strong>A customer API</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>Personal use. Your export is a file, not an integration.</span>
              </li>
              <li>
                <strong>A chatbot on the glass</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>The command line navigates and captures. Ask is offline until a key exists, and it says so.</span>
              </li>
              <li>
                <strong>Dressed-up emptiness</strong>
                <span className="lane-mark" data-status="HELD">HELD</span>
                <span>Sample prices, sample odds, and sample headlines are not used to make a panel look alive.</span>
              </li>
            </ul>
          </div>
        </section>

        <section id="enter" className="site-chapter site-seat">
          <p className="site-index">Enter</p>
          <div>
            <h2>{signedIn ? 'The terminal is open.' : 'Take the seat.'}</h2>
            {signedIn ? (
              <p>
                <Link href="/dashboard">Open the terminal</Link>
              </p>
            ) : (
              <AuthPanel registrationMode={registrationMode} />
            )}
          </div>
        </section>

        <footer className="site-footer">
          <hr className="site-footer-rule" />
          <div className="site-footer-main">
            <div className="site-footer-brand">
              <a className="site-footer-name" href="#top">
                Cave
              </a>
              <p>
                One frame. Labeled feeds. Notes that stay on this server. The
                figures wait past the door.
              </p>
              <dl className="site-status" aria-label="House status">
                <div>
                  <dt>Seat</dt>
                  <dd className={registrationMode === 'open' ? undefined : registrationMode === 'invite' ? 'is-you' : 'is-held'}>
                    <i aria-hidden="true" />
                    {registrationMode === 'closed' ? 'Closed' : registrationMode === 'invite' ? 'Invite' : 'Open'}
                  </dd>
                </div>
                <div>
                  <dt>Trackers</dt>
                  <dd>
                    <i aria-hidden="true" />
                    None
                  </dd>
                </div>
                <div>
                  <dt>Figures</dt>
                  <dd className="is-held">
                    <i aria-hidden="true" />
                    Withheld
                  </dd>
                </div>
                <div>
                  <dt>Clock</dt>
                  <dd className="is-fact">
                    <i aria-hidden="true" />
                    Denver
                  </dd>
                </div>
              </dl>
            </div>
            <nav className="site-footer-cols" aria-label="Footer">
              <div>
                <h2>House</h2>
                <ul>
                  <li><a href="#instrument">Instrument</a></li>
                  <li><a href="#tape">Tape</a></li>
                  <li><a href="#prints">Prints</a></li>
                  <li><a href="#desk">Desk</a></li>
                  <li><a href="#seat">Seat</a></li>
                  <li><a href="#refusals">Refusals</a></li>
                  <li><a href="#enter">Enter</a></li>
                </ul>
              </div>
              <div>
                <h2>Rooms</h2>
                <ul>
                  <li><a href="#instrument">Now</a></li>
                  <li><a href="#instrument">Map</a></li>
                  <li><a href="#seat">Venture</a></li>
                  <li><a href="#refusals">Bots</a></li>
                  <li><a href="#tape">Tape</a></li>
                  <li><a href="#prints">Prints</a></li>
                  <li><a href="#desk">Desk</a></li>
                </ul>
              </div>
              <div>
                <h2>Kept out</h2>
                <ul>
                  <li><a href="#refusals">Ads and trackers</a></li>
                  <li><a href="#prints">A wallet score</a></li>
                  <li><a href="#seat">A printed price</a></li>
                  <li><a href="#desk">A shared notebook</a></li>
                  <li><a href="#refusals">A customer API</a></li>
                </ul>
              </div>
            </nav>
          </div>
          <hr className="site-footer-rule" />
          <div className="site-legal">
            <p>© 2026 Cave, under Nephelis.</p>
            <p>caveterminal.com</p>
          </div>
        </footer>
      </main>
    </div>
  );
}
