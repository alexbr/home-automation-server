'use strict';

import assert from 'assert';
import http from 'http';
import path from 'path';
import express from 'express';
import SonosAlexa from '../dist/routes/sonos-alexa.js';
import settings from '../dist/settings.js';
import { checkAuth } from '../dist/lib/basic-auth.js';
import { fetchJson, fetchText, HttpError } from '../dist/lib/helpers/http-fetch.js';
import SonosAPI from '../dist/lib/sonos-api.js';
import RoomServiceHelper from '../dist/lib/room-service-helper.js';
import { parseSearchTerm, fetchWithAuthRetry, getMusicService } from '../dist/lib/music-search-service.js';

function postJson(port, path, payload, headers = {}) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path,
      method: 'POST',
      headers: Object.assign({
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      }, headers),
    }, (res) => {
      let data = '';
      res.on('data', chunk => {
        data += chunk;
      });
      res.on('end', () => {
        let parsed = data;
        try {
          parsed = JSON.parse(data);
        } catch (_err) {
          // keep text response
        }
        resolve({ statusCode: res.statusCode, body: parsed });
      });
    });

    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function makeEnvelope(request, { appId = 'amzn1.ask.skill.test-id', sessionAttributes = {} } = {}) {
  return {
    version: '1.0',
    session: {
      new: Object.keys(sessionAttributes).length === 0,
      sessionId: 'amzn1.echo-api.session.test',
      application: { applicationId: appId },
      attributes: sessionAttributes,
      user: { userId: 'amzn1.ask.account.test' },
    },
    context: {
      System: {
        application: { applicationId: appId },
        user: { userId: 'amzn1.ask.account.test' },
        device: {
          deviceId: 'amzn1.ask.device.living-room',
          supportedInterfaces: {},
        },
      },
    },
    request: Object.assign({
      requestId: 'amzn1.echo-api.request.test',
      timestamp: new Date().toISOString(),
      locale: 'en-US',
    }, request),
  };
}

function makeIntentRequest(name, slots = {}) {
  return {
    type: 'IntentRequest',
    dialogState: 'STARTED',
    intent: {
      name,
      confirmationStatus: 'NONE',
      slots,
    },
  };
}

async function runTests() {
  // Configure test settings in-memory
  settings.validServices = ['spotify', 'apple', 'library'];
  settings.ampControl = [{ host: 'amp.local', room: 'Living Room' }];

  const recordedSonosCalls = [];
  const recordedAmpCalls = [];
  const recordedRoomChanges = [];

  const mockDiscovery = {
    zones: [{ coordinator: { roomName: 'Living Room' }, members: [{ roomName: 'Living Room' }, { roomName: 'Kitchen' }] }],
    getPlayer: (room) => ({ roomName: room }),
    getAnyPlayer: () => ({ roomName: 'Living Room' }),
  };

  let mockSonosResponder = async (opt) => {
    if (opt.action === 'zones') {
      return mockDiscovery.zones;
    }
    if (opt.action === 'state') {
      return {
        currentTrack: {
          title: 'Rock & Roll',
          artist: 'Led Zeppelin',
        },
      };
    }
    if (opt.action === 'search') {
      return {
        queueTracks: [
          { trackName: 'Wish You Were Here', artistName: 'Pink Floyd' },
          { trackName: 'Wish You Were Here', artistName: 'Incubus' },
        ],
      };
    }
    return { status: 'success' };
  };

  const mockSonosApi = {
    handleAction: async (opt) => {
      recordedSonosCalls.push(opt);
      return mockSonosResponder(opt);
    },
  };

  const mockRoomService = {
    loadRoomAndService: async (_deviceId, room) => ({
      room: room || 'Living Room',
      service: 'spotify',
    }),
    changeCurrent: async (deviceId, room, service) => {
      recordedRoomChanges.push({ deviceId, room, service });
      return { room, service };
    },
  };

  const mockAmpSendCmd = async (host, cmd, options) => {
    recordedAmpCalls.push({ host, cmd, options });
    return 'OK';
  };

  // Build test Express app mirroring app.js middleware setup
  const testApp = express();
  const jsonParser = express.json();
  const urlencodedParser = express.urlencoded({ extended: false });
  testApp.use((req, res, next) => {
    if (req.path === '/sonos-alexa' || req.path.startsWith('/sonos-alexa/')
      || req.path === '/sonos-alexa-strict' || req.path.startsWith('/sonos-alexa-strict/')) {
      return next();
    }
    return jsonParser(req, res, (err) => (err ? next(err) : urlencodedParser(req, res, next)));
  });

  const sonosAlexa = new SonosAlexa(mockDiscovery, {
    appId: 'amzn1.ask.skill.test-id',
    verifySignature: false,
    verifyTimestamp: false,
    handlerDeps: {
      sonosApi: mockSonosApi,
      roomServiceHelper: mockRoomService,
      ampSendCmd: mockAmpSendCmd,
    },
  });
  testApp.use('/sonos-alexa', sonosAlexa.getRouter());

  const strictSonosAlexa = new SonosAlexa(mockDiscovery, {
    appId: 'amzn1.ask.skill.test-id',
    verifySignature: true,
    verifyTimestamp: true,
    handlerDeps: {
      sonosApi: mockSonosApi,
      roomServiceHelper: mockRoomService,
      ampSendCmd: mockAmpSendCmd,
    },
  });
  testApp.use('/sonos-alexa-strict', strictSonosAlexa.getRouter());

  const server = http.createServer(testApp);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const tests = [];
  function test(name, fn) {
    tests.push({ name, fn });
  }

  test('PauseIntent invokes pause and ends session', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('PauseIntent')));
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.version, '1.0');
    assert.strictEqual(res.body.response.shouldEndSession, true);
    assert.strictEqual(res.body.response.outputSpeech.type, 'SSML');
    assert.strictEqual(recordedSonosCalls[0].action, 'pause');
    assert.strictEqual(recordedSonosCalls[0].player.roomName, 'Living Room');
  });

  test('WhatsPlayingIntent renders simple card and cleans & in SSML', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('WhatsPlayingIntent')));
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.response.card.type, 'Simple');
    assert.strictEqual(res.body.response.card.title, 'What\'s playing');
    assert.ok(res.body.response.card.content.includes('Rock & Roll'));
    assert.ok(res.body.response.outputSpeech.ssml.includes('Rock and Roll'));
    assert.ok(!res.body.response.outputSpeech.ssml.includes('&'));
  });

  test('AlbumIntent delegates when Album slot is missing', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('AlbumIntent', {
      Album: { name: 'Album' },
      Artist: { name: 'Artist' },
      Room: { name: 'Room' },
    })));
    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(res.body.response.directives, [{ type: 'Dialog.Delegate' }]);
  });

  test('AlbumIntent resolves artist synonym and plays album', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('AlbumIntent', {
      Album: { name: 'Album', value: 'Dark Side of the Moon' },
      Artist: {
        name: 'Artist',
        value: 'floyd',
        resolutions: {
          resolutionsPerAuthority: [{
            values: [{ value: { name: 'Pink Floyd' } }],
          }],
        },
      },
    })));
    assert.strictEqual(res.statusCode, 200);
    assert.ok(res.body.response.outputSpeech.ssml.includes('Started album Dark Side of the Moon by Pink Floyd'));
    const searchCall = recordedSonosCalls.find(c => c.action === 'musicsearch');
    assert.ok(searchCall);
    assert.deepStrictEqual(searchCall.values, ['spotify', 'album', 'album:Dark Side of the Moon artist:Pink Floyd']);
  });

  test('DebugIntent reports previous intent and resolved slot values', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('DebugIntent')));
    assert.strictEqual(res.statusCode, 200);
    const ssml = res.body.response.outputSpeech.ssml;
    assert.ok(ssml.includes('Intent was AlbumIntent'));
    assert.ok(ssml.includes('resolved value was Pink Floyd'));
  });

  test('SearchIntent multi-turn elicits TrackNumber then plays selected track', async () => {
    recordedSonosCalls.length = 0;
    const step1 = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('SearchIntent', {
      Title: { name: 'Title', value: 'Wish You Were Here' },
    })));
    assert.strictEqual(step1.statusCode, 200);
    assert.deepStrictEqual(step1.body.response.directives, [{
      type: 'Dialog.ElicitSlot',
      slotToElicit: 'TrackNumber',
    }]);
    assert.strictEqual(step1.body.sessionAttributes.tracksToSelect.length, 2);

    const step2 = await postJson(port, '/sonos-alexa', makeEnvelope(
      makeIntentRequest('SearchIntent', { TrackNumber: { name: 'TrackNumber', value: '2' } }),
      { sessionAttributes: step1.body.sessionAttributes }
    ));
    assert.strictEqual(step2.statusCode, 200);
    assert.ok(step2.body.response.outputSpeech.ssml.includes('OK. Playing Wish You Were Here by Incubus.'));
    const playCall = recordedSonosCalls.find(c => c.action === 'playtrack');
    assert.ok(playCall);
    assert.strictEqual(playCall.values[0].artistName, 'Incubus');
  });

  test('SearchIntent handles missing session tracksToSelect gracefully', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(
      makeIntentRequest('SearchIntent', { TrackNumber: { name: 'TrackNumber', value: '1' } })
    ));
    assert.strictEqual(res.statusCode, 200);
    assert.ok(res.body.response.outputSpeech.ssml.includes('valid track number'));
  });

  test('ChangeServiceIntent elicits capitalized Service slot on invalid service', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('ChangeServiceIntent', {
      Service: { name: 'Service', value: 'zune' },
    })));
    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(res.body.response.directives, [{
      type: 'Dialog.ElicitSlot',
      slotToElicit: 'Service',
    }]);
  });

  test('SetSleepIntent speaks sleep duration', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('SetSleepIntent', {
      Duration: { name: 'Duration', value: 'PT30M' },
    })));
    assert.strictEqual(res.statusCode, 200);
    assert.ok(res.body.response.outputSpeech.ssml.includes('Ok. Sleeping in 30 minutes'));
    assert.strictEqual(recordedSonosCalls[0].action, 'sleep');
    assert.deepStrictEqual(recordedSonosCalls[0].values, [1800]);
  });

  test('SetVolumeIntent handles room group volume', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('SetVolumeIntent', {
      Percent: { name: 'Percent', value: '35' },
      Room: { name: 'Room', value: 'Kitchen group' },
    })));
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(recordedSonosCalls[0].action, 'groupvolume');
    assert.strictEqual(recordedSonosCalls[0].player.roomName, 'Kitchen');
    assert.deepStrictEqual(recordedSonosCalls[0].values, ['35']);
  });

  test('AmpOnIntent triggers amp command', async () => {
    recordedAmpCalls.length = 0;
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('AmpOnIntent')));
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(recordedAmpCalls.length, 1);
    assert.strictEqual(recordedAmpCalls[0].cmd, 'pwron');
  });

  test('CanFulfillIntentRequest returns YES for supported intent and NO for unknown', async () => {
    const yesRes = await postJson(port, '/sonos-alexa', makeEnvelope({
      type: 'CanFulfillIntentRequest',
      intent: { name: 'PauseIntent', slots: {} },
    }));
    assert.strictEqual(yesRes.statusCode, 200);
    assert.strictEqual(yesRes.body.response.canFulfillIntent.canFulfill, 'YES');

    const noRes = await postJson(port, '/sonos-alexa', makeEnvelope({
      type: 'CanFulfillIntentRequest',
      intent: { name: 'NonExistentIntent', slots: {} },
    }));
    assert.strictEqual(noRes.statusCode, 200);
    assert.strictEqual(noRes.body.response.canFulfillIntent.canFulfill, 'NO');
  });

  test('Built-in and lifecycle requests work cleanly', async () => {
    const launchRes = await postJson(port, '/sonos-alexa', makeEnvelope({ type: 'LaunchRequest' }));
    assert.strictEqual(launchRes.statusCode, 200);
    assert.ok(launchRes.body.response.outputSpeech.ssml.includes('Welcome to Sonos'));

    const cancelRes = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('AMAZON.CancelIntent')));
    assert.strictEqual(cancelRes.statusCode, 200);
    assert.ok(cancelRes.body.response.outputSpeech.ssml.includes('Cancelled.'));

    const fallbackRes = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('FallbackIntent')));
    assert.strictEqual(fallbackRes.statusCode, 200);
    assert.ok(fallbackRes.body.response.outputSpeech.ssml.includes('sonos commands'));

    const endRes = await postJson(port, '/sonos-alexa', makeEnvelope({
      type: 'SessionEndedRequest',
      reason: 'USER_INITIATED',
    }));
    assert.strictEqual(endRes.statusCode, 200);
  });

  test('Global ErrorHandler returns spoken error when Sonos fails', async () => {
    const origZones = mockDiscovery.zones;
    mockDiscovery.zones = [];
    try {
      const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('PauseIntent')));
      assert.strictEqual(res.statusCode, 200);
      assert.ok(res.body.response.outputSpeech.ssml.includes('No sonos system has been discovered.'));
    } finally {
      mockDiscovery.zones = origZones;
    }
  });

  test('Wrong skill appId is rejected', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(
      makeIntentRequest('PauseIntent'),
      { appId: 'amzn1.ask.skill.wrong-id' }
    ));
    assert.strictEqual(res.statusCode, 500);
  });

  test('Strict ExpressAdapter rejects unsigned requests with HTTP 400 (no body-parser conflict)', async () => {
    const res = await postJson(port, '/sonos-alexa-strict', makeEnvelope(makeIntentRequest('PauseIntent')));
    assert.strictEqual(res.statusCode, 400);
    assert.ok(String(res.body).includes('Request verification failed'));
  });

  test('checkAuth calls next() when settings.auth is not configured', async () => {
    let called = false;
    const middleware = checkAuth({ port: 5005, securePort: 5006, cacheDir: '', webroot: '', presetDir: '', announceVolume: 40 });
    middleware({ headers: {} }, {}, () => {
      called = true;
    });
    assert.strictEqual(called, true);
  });

  test('All Pug templates compile and render cleanly', async () => {
    const viewApp = express();
    viewApp.set('views', path.resolve('views'));
    viewApp.set('view engine', 'pug');

    const renderView = (name, locals) => new Promise((resolve, reject) => {
      viewApp.render(name, locals, (err, html) => (err ? reject(err) : resolve(html)));
    });

    const homeHtml = await renderView('index', { title: 'Home', urlPrefix: '' });
    assert.ok(homeHtml.includes('Amplifier') && homeHtml.includes('Sonos'));

    const errHtml = await renderView('error', { title: 'Error', message: 'Not Found', error: { status: 404, stack: 'trace' }, urlPrefix: '' });
    assert.ok(errHtml.includes('<title>Error</title>') && errHtml.includes('404'));

    const ampHtml = await renderView('amp/index', { title: 'Amp', ampHost: 'amp.local', urlPrefix: '' });
    assert.ok(ampHtml.includes('Amplifier at amp.local'));

    const ampEmptyHtml = await renderView('amp/index', { title: 'Amp', ampHost: undefined, urlPrefix: '' });
    assert.ok(ampEmptyHtml.includes('No amplifier configured'));

    const hsHtml = await renderView('hs100/index', { title: 'HS100', plugsData: { Lamp: { state: true } }, urlPrefix: '' });
    assert.ok(hsHtml.includes('Lamp is on') && hsHtml.includes('/{plugname}'));

    const sonosHtml = await renderView('sonos/index', { title: 'Sonos API', urlPrefix: '' });
    assert.ok(sonosHtml.includes('Zone Control') && sonosHtml.includes('/zones'));
  });

  test('SonosAPI registers all actions synchronously without startup race', async () => {
    const api = new SonosAPI(settings);
    for (const action of ['play', 'pause', 'search', 'musicsearch', 'zones', 'volume', 'preset', 'sleep']) {
      assert.strictEqual(typeof api.actions[action], 'function', `expected action ${action} to be registered`);
    }
  });

  test('RoomServiceHelper uses mysql2/promise pool for read, insert, update, and close', async () => {
    const queries = [];
    let ended = false;
    const rowsByDevice = new Map();

    const mockPool = {
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (sql.startsWith('select count(*)')) {
          const exists = rowsByDevice.has(params[0]) ? 1 : 0;
          return [[{ c: exists }]];
        }
        if (sql.startsWith('select room, service')) {
          const row = rowsByDevice.get(params[0]);
          return [row ? [row] : []];
        }
        if (sql.startsWith('insert into alexa_room_service')) {
          rowsByDevice.set(params[0], { room: params[1], service: params[2] });
          return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('update alexa_room_service')) {
          const deviceId = params[params.length - 1];
          const cur = rowsByDevice.get(deviceId) || { room: '', service: '' };
          if (sql.includes('set room = ?, service = ?')) {
            rowsByDevice.set(deviceId, { room: params[0], service: params[1] });
          } else if (sql.includes('set room = ?')) {
            rowsByDevice.set(deviceId, { room: params[0], service: cur.service });
          } else if (sql.includes('set service = ?')) {
            rowsByDevice.set(deviceId, { room: cur.room, service: params[0] });
          }
          return [{ affectedRows: 1 }];
        }
        return [[]];
      },
      end: async () => {
        ended = true;
      },
    };

    const helper = new RoomServiceHelper(mockPool);
    await helper.changeCurrent('dev-1', 'Kitchen', 'Spotify');
    assert.deepStrictEqual(rowsByDevice.get('dev-1'), { room: 'Kitchen', service: 'spotify' });

    await helper.changeCurrent('dev-1', 'Living Room');
    assert.deepStrictEqual(rowsByDevice.get('dev-1'), { room: 'Living Room', service: 'spotify' });

    const loaded = await helper.loadRoomAndService('dev-1');
    assert.strictEqual(loaded.service, 'spotify');

    await helper.close();
    assert.strictEqual(ended, true);
    assert.ok(queries.length >= 5);
  });

  test('parseSearchTerm extracts track, artist, and album specifiers', async () => {
    const spotifyDef = getMusicService('spotify');
    const parsedTrack = parseSearchTerm('spotify', 'song', 'track:Wish You Were Here artist:Pink Floyd', spotifyDef);
    assert.strictEqual(parsedTrack.searchType, 1);
    assert.strictEqual(decodeURIComponent(parsedTrack.newTerm), 'artist:Pink Floyd track:Wish You Were Here');

    const parsedArtist = parseSearchTerm('spotify', 'song', 'artist:Led Zeppelin', spotifyDef);
    assert.strictEqual(parsedArtist.searchType, 2);
    assert.strictEqual(decodeURIComponent(parsedArtist.newTerm), 'artist:Led Zeppelin');
  });

  if (typeof globalThis.fetch === 'function') {
    test('fetchWithAuthRetry clears stale token and retries once on HTTP 401', async () => {
      let tokenVersion = 1;
      let clearCalls = 0;
      let authCalls = 0;

      const mockServer = http.createServer((req, res) => {
        if (req.headers.authorization === 'Bearer token-2') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ tracks: { items: ['ok'] } }));
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { status: 401, message: 'expired' } }));
        }
      });
      await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
      const mockPort = mockServer.address().port;

      const mockServiceDef = {
        authenticate: async () => {
          authCalls += 1;
        },
        clearToken: () => {
          clearCalls += 1;
          tokenVersion = 2;
        },
        headers: () => ({ Authorization: `Bearer token-${tokenVersion}` }),
      };

      try {
        const result = await fetchWithAuthRetry(`http://127.0.0.1:${mockPort}/search`, mockServiceDef);
        assert.deepStrictEqual(result, { tracks: { items: ['ok'] } });
        assert.strictEqual(clearCalls, 1);
        assert.strictEqual(authCalls, 2);
      } finally {
        await new Promise((resolve) => mockServer.close(resolve));
      }
    });

    test('http-fetch helper handles JSON, text, and HTTP errors via native fetch', async () => {
      const mockServer = http.createServer((req, res) => {
        if (req.url === '/json') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } else if (req.url === '/text') {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('<accounts>ok</accounts>');
        } else {
          res.writeHead(503, { 'Content-Type': 'text/plain' });
          res.end('Service Unavailable');
        }
      });
      await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
      const mockPort = mockServer.address().port;
      try {
        const json = await fetchJson(`http://127.0.0.1:${mockPort}/json`);
        assert.deepStrictEqual(json, { ok: true });

        const text = await fetchText(`http://127.0.0.1:${mockPort}/text`);
        assert.strictEqual(text, '<accounts>ok</accounts>');

        let caught;
        try {
          await fetchJson(`http://127.0.0.1:${mockPort}/fail`);
        } catch (err) {
          caught = err;
        }
        assert.ok(caught instanceof HttpError);
        assert.strictEqual(caught.statusCode, 503);
        assert.strictEqual(caught.body, 'Service Unavailable');
      } finally {
        await new Promise((resolve) => mockServer.close(resolve));
      }
    });
  }

  let passed = 0;
  try {
    for (const t of tests) {
      await t.fn();
      console.log(`PASS: ${t.name}`);
      passed += 1;
    }
    console.log(`\nAll ${passed}/${tests.length} Alexa SDK v2 tests passed.`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
