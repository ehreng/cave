import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  authorizeFeedRequest,
  buildFeedV1,
  feedRateLimit,
  getFeedV1,
  mapFeedProvenance,
  resetFeedStateForTests,
  type FeedSources,
} from './feedV1.ts';

const TOKEN = 'test-feed-token-value';

function req(path: string, init: RequestInit = {}): Request {
  return new Request(`http://localhost${path}`, init);
}

function emptySources(): FeedSources {
  return {
    news: {
      status: 'OFFLINE',
      asOf: null,
      data: { items: [], overflowItems: [] },
    },
    markets: { status: 'OFFLINE', asOf: null, data: [] },
    alerts: { status: 'OFFLINE', asOf: null, data: { items: [] } },
    odds: { status: 'OFFLINE', asOf: null, data: [] },
  };
}

function liveSources(): FeedSources {
  return {
    news: {
      status: 'CACHED',
      asOf: '2027-01-01T12:00:00.000Z',
      data: {
        items: [
          {
            title: 'Wire headline',
            link: 'https://example.test/story',
            source: 'BBC World',
            publishedAt: '2027-01-01T11:55:00.000Z',
          },
        ],
        overflowItems: [],
      },
    },
    markets: {
      status: 'LIVE',
      asOf: '2027-01-01T12:00:01.000Z',
      data: [{ label: 'BTC', priceUsd: 100_000, change24hPct: 1.25 }],
    },
    alerts: {
      status: 'LIVE',
      asOf: '2027-01-01T12:00:02.000Z',
      data: {
        items: [
          {
            id: 'nws-1',
            title: 'Tornado Warning',
            severityLabel: 'Extreme · Immediate',
            magnitude: null,
            place: 'Example County',
            time: '2027-01-01T11:50:00.000Z',
          },
        ],
      },
    },
    odds: {
      status: 'STALE',
      asOf: '2027-01-01T11:00:00.000Z',
      data: [
        {
          question: 'Will the example resolve yes?',
          slug: 'example-market',
          probabilityPct: 42.5,
          change24hPp: -1.5,
        },
      ],
    },
  };
}

describe('feed v1 provenance', () => {
  it('maps CACHED to DELAYED and keeps the other labels', () => {
    assert.equal(mapFeedProvenance('CACHED'), 'DELAYED');
    assert.equal(mapFeedProvenance('LIVE'), 'LIVE');
    assert.equal(mapFeedProvenance('STALE'), 'STALE');
    assert.equal(mapFeedProvenance('OFFLINE'), 'OFFLINE');
    assert.equal(mapFeedProvenance('MODEL'), 'MODEL');
    assert.equal(mapFeedProvenance('UNAVAILABLE'), 'OFFLINE');
  });
});

describe('feed v1 payload', () => {
  it('returns empty arrays when every source is offline', () => {
    const body = buildFeedV1(emptySources(), '2027-01-01T00:00:00.000Z');
    assert.equal(body.feed, 'v1');
    assert.equal(body.provenance, 'OFFLINE');
    assert.deepEqual(body.headlines, []);
    assert.deepEqual(body.alerts, []);
    assert.deepEqual(body.markets, []);
    assert.deepEqual(body.catalysts, []);
  });

  it('maps shared news, alerts, markets, and Polymarket rows without personal fields', () => {
    const body = buildFeedV1(liveSources(), '2027-01-01T12:00:03.000Z');
    assert.equal(body.feed, 'v1');
    assert.equal(body.as_of, '2027-01-01T12:00:03.000Z');
    assert.equal(body.provenance, 'STALE');
    assert.equal(body.headlines.length, 1);
    assert.equal(body.headlines[0].headline, 'Wire headline');
    assert.equal(body.headlines[0].source, 'BBC World');
    assert.equal(body.headlines[0].url, 'https://example.test/story');
    assert.equal(body.headlines[0].provenance, 'DELAYED');
    assert.equal(body.alerts[0].level, 'GRAY_SWAN');
    assert.equal(body.alerts[0].title, 'Tornado Warning');
    assert.equal(body.markets[0].symbol, 'BTC');
    assert.equal(body.markets[0].last, 100_000);
    assert.equal(body.markets[0].change_pct, 1.25);
    assert.equal(body.catalysts[0].id, 'example-market');
    assert.equal(body.catalysts[0].probability, 42.5);
    assert.equal(body.catalysts[0].change_24h, -1.5);

    const json = JSON.stringify(body);
    for (const banned of [
      'userId',
      'username',
      'passkey',
      'invite',
      'watchlist',
      'portfolio',
      'session',
      'AUTH_SECRET',
      'CAVE_FEED_TOKEN',
    ]) {
      assert.equal(json.includes(banned), false, `payload leaked ${banned}`);
    }
  });
});

describe('feed v1 auth', () => {
  const original = process.env.CAVE_FEED_TOKEN;

  beforeEach(() => {
    resetFeedStateForTests();
    process.env.CAVE_FEED_TOKEN = TOKEN;
  });

  afterEach(() => {
    if (original === undefined) delete process.env.CAVE_FEED_TOKEN;
    else process.env.CAVE_FEED_TOKEN = original;
    resetFeedStateForTests();
  });

  it('returns 503 when the env var is unset', () => {
    delete process.env.CAVE_FEED_TOKEN;
    const result = authorizeFeedRequest(req('/api/feed/v1'));
    assert.deepEqual(result, { ok: false, status: 503 });
  });

  it('returns 401 when the token is missing or wrong', () => {
    assert.deepEqual(authorizeFeedRequest(req('/api/feed/v1')), { ok: false, status: 401 });
    assert.deepEqual(
      authorizeFeedRequest(req('/api/feed/v1', { headers: { authorization: 'Bearer wrong' } })),
      { ok: false, status: 401 },
    );
  });

  it('accepts a matching Bearer token', () => {
    assert.deepEqual(
      authorizeFeedRequest(
        req('/api/feed/v1', { headers: { authorization: `Bearer ${TOKEN}` } }),
      ),
      { ok: true },
    );
  });
});

describe('feed v1 rate limit and cache', () => {
  beforeEach(() => resetFeedStateForTests());
  afterEach(() => resetFeedStateForTests());

  it('allows 30 requests a minute and rejects the 31st', () => {
    const r = req('/api/feed/v1', { headers: { 'x-real-ip': '203.0.113.9' } });
    for (let i = 0; i < 30; i++) assert.equal(feedRateLimit(r), true);
    assert.equal(feedRateLimit(r), false);
  });

  it('reuses a snapshot for about 15 seconds', async () => {
    let loads = 0;
    const load = async () => {
      loads += 1;
      return liveSources();
    };
    const first = await getFeedV1(load);
    const second = await getFeedV1(load);
    assert.equal(loads, 1);
    assert.equal(first.as_of, second.as_of);
  });
});
