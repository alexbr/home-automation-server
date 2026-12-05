import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { Request, Response } from 'express';
import type { Pool } from 'mysql2/promise';
import SonosAlexa from '../dist/routes/sonos-alexa.js';
import Sonos from '../dist/routes/sonos.js';
import { createIndexRouter } from '../dist/routes/index.js';
import ampRouter from '../dist/routes/amp.js';
import homeAssistantRouter, {
  createHomeAssistantRouter,
  isEntityAllowed,
  mapRawState,
} from '../dist/routes/home-assistant.js';
import settings from '../dist/settings.js';
import { checkAuth } from '../dist/lib/basic-auth.js';
import { fetchJson, fetchText, HttpError } from '../dist/lib/helpers/http-fetch.js';
import { HaWebSocketBridge } from '../dist/lib/ha-ws-bridge.js';
import type { WebSocketLike, WebSocketMessageEvent } from '../dist/lib/ha-ws-bridge.js';
import SonosAPI from '../dist/lib/sonos-api.js';
import RoomServiceHelper from '../dist/lib/room-service-helper.js';
import DashboardSettingsHelper from '../dist/lib/dashboard-settings-helper.js';
import {
  fetchWithAuthRetry,
  getMusicService,
  parseSearchTerm,
} from '../dist/lib/music-search-service.js';
import { validateSettings } from '../dist/lib/validate-settings.js';
import type {
  MusicTrack,
  Settings,
  SonosActionOptions,
  SonosDiscovery,
  SonosPlayer,
  SonosZone,
} from '../dist/types/index.js';

interface HttpResponse {
  statusCode: number;
  body: unknown;
}

function sendHttp(
  port: number,
  method: string,
  reqPath: string,
  payload?: unknown,
  headers: Record<string, string> = {}
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const body = payload !== undefined ? JSON.stringify(payload) : undefined;
    const reqHeaders: Record<string, string | number> = { ...headers };
    if (body !== undefined) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = Buffer.byteLength(body);
    }

    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method,
        headers: reqHeaders,
      },
      (res) => {
        let data = '';
        res.on('data', (chunk: Buffer) => {
          data += chunk.toString();
        });
        res.on('end', () => {
          let parsed: unknown = data;
          try {
            parsed = JSON.parse(data);
          } catch {
            // keep text response
          }
          resolve({ statusCode: res.statusCode ?? 0, body: parsed });
        });
      }
    );

    req.on('error', reject);
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
  });
}

function postJson(
  port: number,
  reqPath: string,
  payload: unknown,
  headers: Record<string, string> = {}
): Promise<HttpResponse> {
  return sendHttp(port, 'POST', reqPath, payload, headers);
}

interface EnvelopeOptions {
  appId?: string;
  sessionAttributes?: Record<string, unknown>;
}

function makeEnvelope(
  request: Record<string, unknown>,
  { appId = 'amzn1.ask.skill.test-id', sessionAttributes = {} }: EnvelopeOptions = {}
) {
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
    request: {
      requestId: 'amzn1.echo-api.request.test',
      timestamp: new Date().toISOString(),
      locale: 'en-US',
      ...request,
    },
  };
}

function makeIntentRequest(name: string, slots: Record<string, unknown> = {}) {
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

interface AlexaBody {
  version: string;
  sessionAttributes: Record<string, unknown>;
  response: {
    shouldEndSession?: boolean;
    outputSpeech?: { type: string; ssml: string };
    card?: { type: string; title: string; content: string };
    directives?: Array<Record<string, unknown>>;
    canFulfillIntent?: { canFulfill: string };
  };
}

describe('Home Automation Server (ASK SDK v2 + Core Services)', () => {
  const recordedSonosCalls: SonosActionOptions[] = [];
  const recordedAmpCalls: Array<{ host: string; cmd: string; options?: unknown }> = [];
  const recordedRoomChanges: Array<{ deviceId?: string; room?: string; service?: string }> = [];

  const mockPlayer = (roomName: string): SonosPlayer => ({
    uuid: `RINCON_${roomName.replace(/\s+/g, '_')}`,
    roomName,
    baseUrl: 'http://127.0.0.1:1400',
    state: {
      volume: 20,
      mute: false,
      playbackState: 'PLAYING',
      trackNo: 1,
      playMode: { repeat: 'none', shuffle: false, crossfade: false },
      currentTrack: { title: 'Rock & Roll', artist: 'Led Zeppelin' },
    },
    coordinator: {
      uuid: `RINCON_${roomName.replace(/\s+/g, '_')}`,
      roomName,
      avTransportUri: 'x-rincon-queue:RINCON_1#0',
      state: {
        volume: 20,
        mute: false,
        playbackState: 'PLAYING',
        trackNo: 1,
        playMode: { repeat: 'none', shuffle: false, crossfade: false },
        currentTrack: { title: 'Rock & Roll', artist: 'Led Zeppelin' },
      },
      play: async () => undefined,
      pause: async () => undefined,
      nextTrack: async () => undefined,
      previousTrack: async () => undefined,
      clearQueue: async () => undefined,
      getQueue: async () => [],
      addURIToQueue: async () => ({ firsttracknumberenqueued: 1 }),
      setAVTransport: async () => undefined,
      trackSeek: async () => undefined,
      timeSeek: async () => undefined,
      sleep: async () => undefined,
      repeat: async () => undefined,
      shuffle: async () => undefined,
      crossfade: async () => undefined,
      setGroupVolume: async () => undefined,
      muteGroup: async () => undefined,
      unMuteGroup: async () => undefined,
      replaceWithFavorite: async () => undefined,
      replaceWithPlaylist: async () => undefined,
    },
    system: undefined as unknown as SonosDiscovery,
    play: async () => undefined,
    pause: async () => undefined,
    mute: async () => undefined,
    unMute: async () => undefined,
    setVolume: async () => undefined,
    setBass: async () => undefined,
    setTreble: async () => undefined,
    nightMode: async () => undefined,
    speechEnhancement: async () => undefined,
    setAVTransport: async () => undefined,
    becomeCoordinatorOfStandaloneGroup: async () => undefined,
    subEnable: async () => undefined,
    subDisable: async () => undefined,
    subGain: async () => undefined,
    subCrossover: async () => undefined,
    subPolarity: async () => undefined,
    browse: async () => ({ items: [], startIndex: 0, numberReturned: 0, totalMatches: 0 }),
  });

  const livingRoomPlayer = mockPlayer('Living Room');
  const kitchenPlayer = mockPlayer('Kitchen');

  const initialZones: SonosZone[] = [
    {
      uuid: livingRoomPlayer.uuid,
      coordinator: livingRoomPlayer,
      members: [livingRoomPlayer, kitchenPlayer],
    },
  ];

  const mockDiscovery: SonosDiscovery = {
    zones: initialZones,
    players: [livingRoomPlayer, kitchenPlayer],
    getPlayer: (room: string) => {
      const lower = room.toLowerCase();
      if (lower === 'living room') return livingRoomPlayer;
      if (lower === 'kitchen') return kitchenPlayer;
      return undefined;
    },
    getAnyPlayer: () => livingRoomPlayer,
    getPlayerByUUID: () => livingRoomPlayer,
    getServiceId: () => '9',
    getServiceType: () => '2311',
    getFavorites: async () => [{ title: 'Chill' }],
    getPlaylists: async () => [{ title: 'Roadtrip' }],
    applyPreset: async () => undefined,
    refreshShareIndex: async () => undefined,
    on: () => undefined,
    removeListener: () => undefined,
  };
  livingRoomPlayer.system = mockDiscovery;
  kitchenPlayer.system = mockDiscovery;

  const mockSonosApi = {
    handleAction: async (opt: SonosActionOptions): Promise<unknown> => {
      recordedSonosCalls.push(opt);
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
            { trackName: 'Wish You Were Here', artistName: 'Pink Floyd', uri: 'u1', metadata: 'm1' },
            { trackName: 'Wish You Were Here', artistName: 'Incubus', uri: 'u2', metadata: 'm2' },
          ] as MusicTrack[],
        };
      }
      return { status: 'success' };
    },
  };

  const mockRoomService = {
    loadRoomAndService: async (_deviceId: string | undefined, room?: string) => ({
      room: room || 'Living Room',
      service: 'spotify',
    }),
    changeCurrent: async (deviceId: string | undefined, room?: string, service?: string) => {
      recordedRoomChanges.push({ deviceId, room, service });
      return { room, service };
    },
  };

  const mockAmpSendCmd = async (host: string, cmd: string, options?: unknown) => {
    recordedAmpCalls.push({ host, cmd, options });
    return 'OK';
  };

  let server: http.Server;
  let port: number;
  let originalAuth: Settings['auth'];

  interface MockDeviceRow {
    device_id: string;
    device_name: string | null;
    settings_json: string;
    updated_at: Date;
  }

  function createMockDeviceSettingsPool() {
    const store = new Map<string, MockDeviceRow>();
    const queries: string[] = [];

    const mockPool = {
      async query(sql: string, params: unknown[] = []) {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        queries.push(normalized);

        if (normalized.startsWith('CREATE TABLE IF NOT EXISTS dashboard_device_settings')) {
          return [{ affectedRows: 0 }, []];
        }
        if (normalized.startsWith('SELECT device_id, device_name, settings_json, updated_at FROM dashboard_device_settings')) {
          const deviceId = String(params[0] ?? '');
          const row = store.get(deviceId);
          return [row ? [row] : [], []];
        }
        if (normalized.startsWith('INSERT INTO dashboard_device_settings')) {
          const deviceId = String(params[0] ?? '');
          const deviceName = params[1] === null || params[1] === undefined ? null : String(params[1]);
          const settingsJson = String(params[2] ?? '{}');
          store.set(deviceId, {
            device_id: deviceId,
            device_name: deviceName,
            settings_json: settingsJson,
            updated_at: new Date(),
          });
          return [{ affectedRows: 1 }, []];
        }
        if (normalized.startsWith('DELETE FROM dashboard_device_settings')) {
          const deviceId = String(params[0] ?? '');
          const existed = store.delete(deviceId);
          return [{ affectedRows: existed ? 1 : 0 }, []];
        }
        throw new Error(`Unexpected SQL query in mock pool: ${normalized}`);
      },
      async end() {
        return undefined;
      },
    };

    return {
      pool: mockPool as unknown as Pool,
      store,
      queries,
    };
  }

  let mockDeviceSettingsHelper: DashboardSettingsHelper;

  before(async () => {
    originalAuth = settings.auth;
    settings.auth = undefined;
    settings.validServices = ['spotify', 'apple', 'library'];
    settings.ampControl = [{ host: 'amp.local', room: 'Living Room' }];
    mockDeviceSettingsHelper = new DashboardSettingsHelper(createMockDeviceSettingsPool().pool);

    const testApp = express();
    testApp.use(cookieParser());
    const jsonParser = express.json();
    const urlencodedParser = express.urlencoded({ extended: false });
    testApp.use((req, res, next) => {
      if (
        req.path === '/sonos-alexa'
        || req.path.startsWith('/sonos-alexa/')
        || req.path === '/sonos-alexa-strict'
        || req.path.startsWith('/sonos-alexa-strict/')
      ) {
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

    const sonosRoute = new Sonos(mockDiscovery, new SonosAPI(settings));
    testApp.use('/sonos', sonosRoute.getRouter());
    testApp.use('/amp', ampRouter);
    testApp.use('/ha', homeAssistantRouter);
    testApp.use('/', createIndexRouter(mockDeviceSettingsHelper));

    server = http.createServer(testApp);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  after(async () => {
    settings.auth = originalAuth;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('PauseIntent invokes pause and ends session', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('PauseIntent')));
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    assert.equal(body.version, '1.0');
    assert.equal(body.response.shouldEndSession, true);
    assert.equal(body.response.outputSpeech?.type, 'SSML');
    assert.equal(recordedSonosCalls[0].action, 'pause');
    assert.equal(recordedSonosCalls[0].player.roomName, 'Living Room');
  });

  it('WhatsPlayingIntent renders simple card and cleans & in SSML', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('WhatsPlayingIntent')));
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    assert.equal(body.response.card?.type, 'Simple');
    assert.equal(body.response.card?.title, "What's playing");
    assert.ok(body.response.card?.content.includes('Rock & Roll'));
    assert.ok(body.response.outputSpeech?.ssml.includes('Rock and Roll'));
    assert.ok(!body.response.outputSpeech?.ssml.includes('&'));
  });

  it('AlbumIntent delegates when Album slot is missing', async () => {
    const res = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(
        makeIntentRequest('AlbumIntent', {
          Album: { name: 'Album' },
          Artist: { name: 'Artist' },
          Room: { name: 'Room' },
        })
      )
    );
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    assert.deepEqual(body.response.directives, [{ type: 'Dialog.Delegate' }]);
  });

  it('AlbumIntent resolves artist synonym and plays album', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(
        makeIntentRequest('AlbumIntent', {
          Album: { name: 'Album', value: 'Dark Side of the Moon' },
          Artist: {
            name: 'Artist',
            value: 'floyd',
            resolutions: {
              resolutionsPerAuthority: [{ values: [{ value: { name: 'Pink Floyd' } }] }],
            },
          },
        })
      )
    );
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    assert.ok(body.response.outputSpeech?.ssml.includes('Started album Dark Side of the Moon by Pink Floyd'));
    const searchCall = recordedSonosCalls.find((c) => c.action === 'musicsearch');
    assert.ok(searchCall);
    assert.deepEqual(searchCall.values, ['spotify', 'album', 'album:Dark Side of the Moon artist:Pink Floyd']);
  });

  it('DebugIntent reports previous intent and resolved slot values', async () => {
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('DebugIntent')));
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    const ssml = body.response.outputSpeech?.ssml ?? '';
    assert.ok(ssml.includes('Intent was AlbumIntent'));
    assert.ok(ssml.includes('resolved value was Pink Floyd'));
  });

  it('SearchIntent multi-turn elicits TrackNumber then plays selected track', async () => {
    recordedSonosCalls.length = 0;
    const step1 = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(makeIntentRequest('SearchIntent', { Title: { name: 'Title', value: 'Wish You Were Here' } }))
    );
    const body1 = step1.body as AlexaBody;
    assert.equal(step1.statusCode, 200);
    assert.equal(body1.response.directives?.length, 1);
    assert.equal(body1.response.directives?.[0].type, 'Dialog.ElicitSlot');
    assert.equal(body1.response.directives?.[0].slotToElicit, 'TrackNumber');
    assert.equal((body1.response.directives?.[0] as { updatedIntent?: { name: string } }).updatedIntent?.name, 'SearchIntent');
    assert.equal((body1.sessionAttributes.tracksToSelect as MusicTrack[]).length, 2);

    const step2 = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(makeIntentRequest('SearchIntent', { TrackNumber: { name: 'TrackNumber', value: '2' } }), {
        sessionAttributes: body1.sessionAttributes,
      })
    );
    const body2 = step2.body as AlexaBody;
    assert.equal(step2.statusCode, 200);
    assert.ok(body2.response.outputSpeech?.ssml.includes('OK. Playing Wish You Were Here by Incubus.'));
    const playCall = recordedSonosCalls.find((c) => c.action === 'playtrack');
    assert.ok(playCall);
    assert.equal((playCall.values[0] as MusicTrack).artistName, 'Incubus');
  });

  it('SearchIntent handles missing session tracksToSelect gracefully', async () => {
    const res = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(makeIntentRequest('SearchIntent', { TrackNumber: { name: 'TrackNumber', value: '1' } }))
    );
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    assert.ok(body.response.outputSpeech?.ssml.includes('valid track number'));
  });

  it('ChangeServiceIntent elicits capitalized Service slot on invalid service', async () => {
    const res = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(makeIntentRequest('ChangeServiceIntent', { Service: { name: 'Service', value: 'zune' } }))
    );
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    assert.equal(body.response.directives?.length, 1);
    assert.equal(body.response.directives?.[0].type, 'Dialog.ElicitSlot');
    assert.equal(body.response.directives?.[0].slotToElicit, 'Service');
    assert.equal((body.response.directives?.[0] as { updatedIntent?: { name: string } }).updatedIntent?.name, 'ChangeServiceIntent');
  });

  it('SetSleepIntent speaks sleep duration', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(makeIntentRequest('SetSleepIntent', { Duration: { name: 'Duration', value: 'PT30M' } }))
    );
    const body = res.body as AlexaBody;
    assert.equal(res.statusCode, 200);
    assert.ok(body.response.outputSpeech?.ssml.includes('Ok. Sleeping in 30 minutes'));
    assert.equal(recordedSonosCalls[0].action, 'sleep');
    assert.deepEqual(recordedSonosCalls[0].values, [1800]);
  });

  it('SetVolumeIntent handles room group volume', async () => {
    recordedSonosCalls.length = 0;
    const res = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(
        makeIntentRequest('SetVolumeIntent', {
          Percent: { name: 'Percent', value: '35' },
          Room: { name: 'Room', value: 'Kitchen group' },
        })
      )
    );
    assert.equal(res.statusCode, 200);
    assert.equal(recordedSonosCalls[0].action, 'groupvolume');
    assert.equal(recordedSonosCalls[0].player.roomName, 'Kitchen');
    assert.deepEqual(recordedSonosCalls[0].values, ['35']);
  });

  it('AmpOnIntent triggers amp command', async () => {
    recordedAmpCalls.length = 0;
    const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('AmpOnIntent')));
    assert.equal(res.statusCode, 200);
    assert.equal(recordedAmpCalls.length, 1);
    assert.equal(recordedAmpCalls[0].cmd, 'pwron');
  });

  it('CanFulfillIntentRequest returns YES for supported intent and NO for unknown', async () => {
    const yesRes = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope({ type: 'CanFulfillIntentRequest', intent: { name: 'PauseIntent', slots: {} } })
    );
    assert.equal(yesRes.statusCode, 200);
    assert.equal((yesRes.body as AlexaBody).response.canFulfillIntent?.canFulfill, 'YES');

    const noRes = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope({ type: 'CanFulfillIntentRequest', intent: { name: 'NonExistentIntent', slots: {} } })
    );
    assert.equal(noRes.statusCode, 200);
    assert.equal((noRes.body as AlexaBody).response.canFulfillIntent?.canFulfill, 'NO');
  });

  it('Built-in and lifecycle requests work cleanly', async () => {
    const launchRes = await postJson(port, '/sonos-alexa', makeEnvelope({ type: 'LaunchRequest' }));
    assert.equal(launchRes.statusCode, 200);
    assert.ok((launchRes.body as AlexaBody).response.outputSpeech?.ssml.includes('Welcome to Sonos'));

    const cancelRes = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('AMAZON.CancelIntent')));
    assert.equal(cancelRes.statusCode, 200);
    assert.ok((cancelRes.body as AlexaBody).response.outputSpeech?.ssml.includes('Cancelled.'));

    const fallbackRes = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('FallbackIntent')));
    assert.equal(fallbackRes.statusCode, 200);
    assert.ok((fallbackRes.body as AlexaBody).response.outputSpeech?.ssml.includes('sonos commands'));

    const endRes = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope({ type: 'SessionEndedRequest', reason: 'USER_INITIATED' })
    );
    assert.equal(endRes.statusCode, 200);
  });

  it('Global ErrorHandler returns spoken error when Sonos fails', async () => {
    const origZones = mockDiscovery.zones;
    mockDiscovery.zones = [];
    try {
      const res = await postJson(port, '/sonos-alexa', makeEnvelope(makeIntentRequest('PauseIntent')));
      assert.equal(res.statusCode, 200);
      assert.ok((res.body as AlexaBody).response.outputSpeech?.ssml.includes('No sonos system has been discovered.'));
    } finally {
      mockDiscovery.zones = origZones;
    }
  });

  it('Wrong skill appId is rejected', async () => {
    const res = await postJson(
      port,
      '/sonos-alexa',
      makeEnvelope(makeIntentRequest('PauseIntent'), { appId: 'amzn1.ask.skill.wrong-id' })
    );
    assert.equal(res.statusCode, 500);
  });

  it('Strict ExpressAdapter rejects unsigned requests with HTTP 400 (no body-parser conflict)', async () => {
    const res = await postJson(port, '/sonos-alexa-strict', makeEnvelope(makeIntentRequest('PauseIntent')));
    assert.equal(res.statusCode, 400);
    assert.ok(String(res.body).includes('Request verification failed'));
  });

  it('/sonos HTTP routes serve zones, execute actions, and return 500 for unknown actions', async () => {
    const zonesRes = await sendHttp(port, 'GET', '/sonos/zones');
    assert.equal(zonesRes.statusCode, 200);
    const zones = zonesRes.body as Array<{ coordinator: { roomName: string }; members: unknown[] }>;
    assert.equal(zones.length, 1);
    assert.equal(zones[0].coordinator.roomName, 'Living Room');
    assert.equal(zones[0].members.length, 2);

    const unknownRes = await sendHttp(port, 'GET', '/sonos/Living%20Room/notanaction');
    assert.equal(unknownRes.statusCode, 500);
    assert.equal((unknownRes.body as { status: string }).status, 'error');
  });

  it('GET /api/config returns per-system endpoints and dashboard widget defaults', async () => {
    const res = await sendHttp(port, 'GET', '/api/config');
    assert.equal(res.statusCode, 200);
    const body = res.body as {
      systems: {
        sonos: { basePath: string; validServices: string[] };
        amp: { basePath: string; configured: boolean; amps: Array<{ host: string; room: string }> };
        hs100: { basePath: string; enabled: boolean };
      };
      dashboard: {
        widgets: Array<{ id: string; enabled: boolean }>;
        pinnedFavorites: string[];
      };
    };
    assert.ok(body.systems.sonos.basePath.endsWith('/sonos'));
    assert.deepEqual(body.systems.sonos.validServices, ['spotify', 'apple', 'library']);
    assert.ok(body.systems.amp.basePath.endsWith('/amp'));
    assert.equal(body.systems.amp.configured, true);
    assert.equal(body.systems.amp.amps[0].host, 'amp.local');
    assert.ok(body.systems.hs100.basePath.endsWith('/hs100'));
    assert.equal(body.systems.hs100.enabled, true);
    assert.ok(body.dashboard.widgets.some((w) => w.id === 'sonos-player'));
    assert.ok(body.dashboard.widgets.some((w) => w.id === 'ha-favorites'));
    assert.ok(body.dashboard.widgets.some((w) => w.id === 'hs100'));
    assert.equal(body.dashboard.pinnedFavorites.length, 7);
    assert.equal(body.dashboard.pinnedFavorites[0], 'Jazz');
    assert.ok(body.dashboard.pinnedFavorites.includes('BassDrive'));
    assert.equal(body.dashboard.pinnedFavorites[6], 'White Noise');
  });

  it('/amp/api endpoints return info and enforce configured amp host validation', async () => {
    const infoRes = await sendHttp(port, 'GET', '/amp/api/info');
    assert.equal(infoRes.statusCode, 200);
    const infoBody = infoRes.body as { status: string; configured: boolean; host: string | null };
    assert.equal(infoBody.status, 'success');
    assert.equal(infoBody.configured, true);
    assert.equal(infoBody.host, 'amp.local');

    const badHostRes = await postJson(port, '/amp/api/command/pwron', { host: '169.254.169.254' });
    assert.equal(badHostRes.statusCode, 400);
    assert.equal((badHostRes.body as { status: string }).status, 'error');

    const prevAmpControl = settings.ampControl;
    settings.ampControl = [];
    try {
      const unconfiguredRes = await postJson(port, '/amp/api/command/pwron', {});
      assert.equal(unconfiguredRes.statusCode, 400);
      assert.equal((unconfiguredRes.body as { status: string }).status, 'error');
    } finally {
      settings.ampControl = prevAmpControl;
    }
  });

  it('GET /sonos/preset returns array of preset names cleanly', async () => {
    const res = await sendHttp(port, 'GET', '/sonos/preset');
    assert.equal(res.statusCode, 200);
    assert.ok(Array.isArray(res.body));
  });

  it('GET /sonos/art rejects invalid or external art paths with HTTP 400', async () => {
    const externalRes = await sendHttp(port, 'GET', '/sonos/art?path=http://evil.com/x.jpg');
    assert.equal(externalRes.statusCode, 400);

    const traversalRes = await sendHttp(port, 'GET', '/sonos/art?path=/getaa/../etc/passwd');
    assert.equal(traversalRes.statusCode, 400);

    const nonArtRes = await sendHttp(port, 'GET', '/sonos/art?path=/etc/passwd');
    assert.equal(nonArtRes.statusCode, 400);
  });

  it('checkAuth calls next() when settings.auth is not configured', () => {
    let called = false;
    const middleware = checkAuth({
      port: 5005,
      securePort: 5006,
      cacheDir: '',
      webroot: '',
      presetDir: '',
      announceVolume: 40,
    });
    middleware({ headers: {} } as Request, {} as Response, () => {
      called = true;
    });
    assert.equal(called, true);
  });

  it('All Pug templates compile and render cleanly', async () => {
    const viewApp = express();
    viewApp.set('views', path.resolve('views'));
    viewApp.set('view engine', 'pug');

    const renderView = (name: string, locals: Record<string, unknown>) =>
      new Promise<string>((resolve, reject) => {
        viewApp.render(name, locals, (err, html) => (err ? reject(err) : resolve(html)));
      });

    const homeHtml = await renderView('index', { title: 'Home', urlPrefix: '' });
    assert.ok(homeHtml.includes('Amplifier') && homeHtml.includes('Sonos'));

    const errHtml = await renderView('error', {
      title: 'Error',
      message: 'Not Found',
      error: { status: 404, stack: 'trace' },
      urlPrefix: '',
    });
    assert.ok(errHtml.includes('<title>Error</title>') && errHtml.includes('404'));

    const ampHtml = await renderView('amp/index', { title: 'Amp', ampHost: 'amp.local', urlPrefix: '' });
    assert.ok(ampHtml.includes('Amplifier at amp.local'));

    const ampEmptyHtml = await renderView('amp/index', { title: 'Amp', ampHost: undefined, urlPrefix: '' });
    assert.ok(ampEmptyHtml.includes('No amplifier configured'));

    const hsHtml = await renderView('hs100/index', {
      title: 'HS100',
      plugsData: { Lamp: { state: true } },
      urlPrefix: '',
    });
    assert.ok(hsHtml.includes('Lamp is on') && hsHtml.includes('/{plugname}'));

    const sonosHtml = await renderView('sonos/index', { title: 'Sonos API', urlPrefix: '' });
    assert.ok(sonosHtml.includes('Zone Control') && sonosHtml.includes('/zones'));
  });

  it('SonosAPI registers all actions synchronously without startup race', () => {
    const api = new SonosAPI(settings);
    for (const action of ['play', 'pause', 'search', 'musicsearch', 'zones', 'volume', 'preset', 'sleep']) {
      assert.equal(typeof api.actions[action], 'function', `expected action ${action} to be registered`);
    }
  });

  it('RoomServiceHelper uses mysql2/promise pool for read, insert, update, and close', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    let ended = false;
    const rowsByDevice = new Map<string, { room: string; service: string }>();

    const mockPool = {
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.startsWith('select count(*)')) {
          const exists = rowsByDevice.has(String(params[0])) ? 1 : 0;
          return [[{ c: exists }]];
        }
        if (sql.startsWith('select room, service')) {
          const row = rowsByDevice.get(String(params[0]));
          return [row ? [row] : []];
        }
        if (sql.startsWith('insert into alexa_room_service')) {
          rowsByDevice.set(String(params[0]), { room: String(params[1]), service: String(params[2]) });
          return [{ affectedRows: 1 }];
        }
        if (sql.startsWith('update alexa_room_service')) {
          const deviceId = String(params[params.length - 1]);
          const cur = rowsByDevice.get(deviceId) || { room: '', service: '' };
          if (sql.includes('set room = ?, service = ?')) {
            rowsByDevice.set(deviceId, { room: String(params[0]), service: String(params[1]) });
          } else if (sql.includes('set room = ?')) {
            rowsByDevice.set(deviceId, { room: String(params[0]), service: cur.service });
          } else if (sql.includes('set service = ?')) {
            rowsByDevice.set(deviceId, { room: cur.room, service: String(params[0]) });
          }
          return [{ affectedRows: 1 }];
        }
        return [[]];
      },
      end: async () => {
        ended = true;
      },
    } as unknown as Pool;

    const helper = new RoomServiceHelper(mockPool);
    await helper.changeCurrent('dev-1', 'Kitchen', 'Spotify');
    assert.deepEqual(rowsByDevice.get('dev-1'), { room: 'Kitchen', service: 'spotify' });

    await helper.changeCurrent('dev-1', 'Living Room');
    assert.deepEqual(rowsByDevice.get('dev-1'), { room: 'Living Room', service: 'spotify' });

    const loaded = await helper.loadRoomAndService('dev-1');
    assert.equal(loaded.service, 'spotify');

    await helper.close();
    assert.equal(ended, true);
    assert.ok(queries.length >= 5);
  });

  it('parseSearchTerm extracts track, artist, and album specifiers', () => {
    const spotifyDef = getMusicService('spotify');
    const parsedTrack = parseSearchTerm('spotify', 'song', 'track:Wish You Were Here artist:Pink Floyd', spotifyDef);
    assert.equal(parsedTrack.searchType, 1);
    assert.equal(decodeURIComponent(parsedTrack.newTerm), 'artist:"Pink Floyd" track:"Wish You Were Here"');

    const parsedArtist = parseSearchTerm('spotify', 'song', 'artist:Led Zeppelin', spotifyDef);
    assert.equal(parsedArtist.searchType, 2);
    assert.equal(decodeURIComponent(parsedArtist.newTerm), 'artist:"Led Zeppelin"');

    const parsedAlbum = parseSearchTerm('spotify', 'album', 'album:Dark Side of the Moon artist:Pink Floyd', spotifyDef);
    assert.equal(parsedAlbum.searchType, 0);
    assert.equal(decodeURIComponent(parsedAlbum.newTerm), 'album:"Dark Side of the Moon" artist:"Pink Floyd"');
  });

  it('fetchWithAuthRetry clears stale token and retries once on HTTP 401', async () => {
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
    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = (mockServer.address() as AddressInfo).port;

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
      assert.deepEqual(result, { tracks: { items: ['ok'] } });
      assert.equal(clearCalls, 1);
      assert.equal(authCalls, 2);
    } finally {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });

  it('http-fetch helper handles JSON, text, and HTTP errors via native fetch', async () => {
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
    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    const mockPort = (mockServer.address() as AddressInfo).port;
    try {
      const json = await fetchJson<{ ok: boolean }>(`http://127.0.0.1:${mockPort}/json`);
      assert.deepEqual(json, { ok: true });

      const text = await fetchText(`http://127.0.0.1:${mockPort}/text`);
      assert.equal(text, '<accounts>ok</accounts>');

      let caught: unknown;
      try {
        await fetchJson(`http://127.0.0.1:${mockPort}/fail`);
      } catch (err) {
        caught = err;
      }
      assert.ok(caught instanceof HttpError);
      assert.equal(caught.statusCode, 503);
      assert.equal(caught.body, 'Service Unavailable');
    } finally {
      await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    }
  });

  it('validateSettings reports warnings for invalid or incomplete config', () => {
    const base: Settings = {
      port: 5005,
      securePort: 5006,
      cacheDir: '/tmp/cache',
      webroot: '/tmp/static',
      presetDir: '/tmp/presets',
      announceVolume: 40,
    };
    assert.deepEqual(validateSettings(base), []);

    const warnings = validateSettings({
      ...base,
      port: 99999,
      https: {},
      autoSaveRoom: true,
      validServices: ['spotify'],
      alexaVerifySignature: false,
      ampControl: [{ host: '', room: 'Living Room' }],
      homeAssistant: {},
    });
    assert.equal(warnings.length, 8);
  });

  it('/ha/api endpoints proxy states safely, filter entities, and enforce service allowlists', async () => {
    const prevHa = settings.homeAssistant;
    let lastAuthHeader: string | undefined;
    let lastServiceCall: { url: string; body: unknown } | undefined;

    const mockHaServer = http.createServer((req, res) => {
      lastAuthHeader = req.headers.authorization;
      if (req.url === '/api/states' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            {
              entity_id: 'light.living_room',
              state: 'on',
              attributes: { friendly_name: 'Living Room', brightness: 128, secret_extra: 'ignore' },
            },
            {
              entity_id: 'switch.christmas_lights',
              state: 'off',
              attributes: { friendly_name: 'Christmas Lights' },
            },
            {
              entity_id: 'automation.nightly',
              state: 'on',
              attributes: { friendly_name: 'Nightly Automation' },
            },
          ])
        );
        return;
      }

      if (req.url === '/api/services/switch/toggle' && req.method === 'POST') {
        let raw = '';
        req.on('data', (chunk: Buffer) => {
          raw += chunk.toString();
        });
        req.on('end', () => {
          lastServiceCall = { url: req.url || '', body: JSON.parse(raw) };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([{ entity_id: 'switch.christmas_lights', state: 'on', attributes: {} }]));
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockHaServer.listen(0, '127.0.0.1', resolve));
    const haPort = (mockHaServer.address() as AddressInfo).port;

    settings.homeAssistant = {
      url: `http://127.0.0.1:${haPort}`,
      token: 'ha-secret-token',
      entities: ['switch.christmas_lights', 'light.living_room'],
    };

    try {
      const infoRes = await sendHttp(port, 'GET', '/ha/api/info');
      assert.equal(infoRes.statusCode, 200);
      const infoBody = infoRes.body as { configured: boolean; url: string; token?: string };
      assert.equal(infoBody.configured, true);
      assert.equal(infoBody.url, `http://127.0.0.1:${haPort}`);
      assert.equal(infoBody.token, undefined);

      const statesRes = await sendHttp(port, 'GET', '/ha/api/states');
      assert.equal(statesRes.statusCode, 200);
      assert.equal(lastAuthHeader, 'Bearer ha-secret-token');
      const statesBody = statesRes.body as {
        entities: Array<{ entity_id: string; domain: string; attributes: Record<string, unknown> }>;
      };
      assert.deepEqual(
        statesBody.entities.map((e) => e.entity_id),
        ['switch.christmas_lights', 'light.living_room']
      );
      assert.equal(statesBody.entities[1].attributes.secret_extra, undefined);

      const okServiceRes = await postJson(port, '/ha/api/service/switch/toggle', {
        entity_id: 'switch.christmas_lights',
      });
      assert.equal(okServiceRes.statusCode, 200);
      assert.deepEqual(lastServiceCall, {
        url: '/api/services/switch/toggle',
        body: { entity_id: 'switch.christmas_lights' },
      });

      const disallowedRes = await postJson(port, '/ha/api/service/homeassistant/stop', {
        entity_id: 'homeassistant.main',
      });
      assert.equal(disallowedRes.statusCode, 400);

      const wrongDomainRes = await postJson(port, '/ha/api/service/light/toggle', {
        entity_id: 'switch.christmas_lights',
      });
      assert.equal(wrongDomainRes.statusCode, 400);

      const notAllowlistedRes = await postJson(port, '/ha/api/service/switch/toggle', {
        entity_id: 'switch.unlisted',
      });
      assert.equal(notAllowlistedRes.statusCode, 403);
    } finally {
      settings.homeAssistant = prevHa;
      await new Promise<void>((resolve) => mockHaServer.close(() => resolve()));
    }
  });

  it('DashboardSettingsHelper persists per-device prefs cleanly and creates table lazily', async () => {
    const { pool, store, queries } = createMockDeviceSettingsPool();
    const helper = new DashboardSettingsHelper(pool);

    assert.equal(helper.isAvailable(), true);
    assert.equal(await helper.getDevicePrefs('tablet-kitchen'), null);
    assert.ok(queries.some((q) => q.startsWith('CREATE TABLE IF NOT EXISTS dashboard_device_settings')));

    const saved = await helper.saveDevicePrefs('tablet-kitchen', {
      widgets: [{ id: 'sonos-player', enabled: true, wide: false }],
      selectedRoom: 'Kitchen',
      deviceName: 'Kitchen Display',
    });

    assert.equal(saved.selectedRoom, 'Kitchen');
    assert.equal(saved.deviceName, 'Kitchen Display');
    assert.ok(store.has('tablet-kitchen'));

    const loaded = await helper.getDevicePrefs('tablet-kitchen');
    assert.deepEqual(loaded?.widgets, [{ id: 'sonos-player', enabled: true, wide: false }]);
    assert.equal(loaded?.selectedRoom, 'Kitchen');
    assert.equal(loaded?.deviceName, 'Kitchen Display');

    await assert.rejects(() => helper.getDevicePrefs('../bad-id'), /Invalid device ID/);

    assert.equal(await helper.deleteDevicePrefs('tablet-kitchen'), true);
    assert.equal(await helper.deleteDevicePrefs('tablet-kitchen'), false);
    assert.equal(await helper.getDevicePrefs('tablet-kitchen'), null);
  });

  it('/api/device-settings supports per-device CRUD, cookie identity, validation, and local fallback', async () => {
    const kitchenInitial = await sendHttp(port, 'GET', '/api/device-settings?device=kitchen-wall');
    assert.equal(kitchenInitial.statusCode, 200);
    assert.deepEqual(kitchenInitial.body, {
      deviceId: 'kitchen-wall',
      storage: 'mysql',
      prefs: null,
    });

    const saveKitchen = await sendHttp(port, 'PUT', '/api/device-settings?device=kitchen-wall', {
      widgets: [
        { id: 'amp', enabled: true, wide: true },
        { id: 'hs100', enabled: false, wide: false },
      ],
      selectedRoom: 'Kitchen',
      deviceName: 'Kitchen Kiosk',
      haPinnedEntities: ['light.kitchen_light', 'switch.kitchen_cabinet_light'],
      haControlOrder: ['light.kitchen_light', 'light.kitchen_island_light'],
      sonosFavoriteOrder: ['BassDrive', 'Jazz', 'Groove Salad'],
      haHiddenSensors: ['sensor.hidden_one'],
      haSensorOrder: ['sensor.living_room_temp', 'sensor.outside_temp'],
    });
    assert.equal(saveKitchen.statusCode, 200);
    const saveKitchenBody = saveKitchen.body as {
      ok: boolean;
      deviceId: string;
      storage: string;
      prefs: {
        widgets: Array<{ id: string; enabled: boolean; wide: boolean }>;
        selectedRoom: string;
        deviceName: string;
        haPinnedEntities: string[];
        haControlOrder: string[];
        sonosFavoriteOrder: string[];
        haHiddenSensors: string[];
        haSensorOrder: string[];
      };
    };
    assert.equal(saveKitchenBody.ok, true);
    assert.equal(saveKitchenBody.deviceId, 'kitchen-wall');
    assert.equal(saveKitchenBody.storage, 'mysql');
    assert.equal(saveKitchenBody.prefs.selectedRoom, 'Kitchen');
    assert.equal(saveKitchenBody.prefs.deviceName, 'Kitchen Kiosk');
    assert.deepEqual(saveKitchenBody.prefs.haPinnedEntities, [
      'light.kitchen_light',
      'switch.kitchen_cabinet_light',
    ]);
    assert.deepEqual(saveKitchenBody.prefs.haControlOrder, [
      'light.kitchen_light',
      'light.kitchen_island_light',
    ]);
    assert.deepEqual(saveKitchenBody.prefs.sonosFavoriteOrder, ['BassDrive', 'Jazz', 'Groove Salad']);
    assert.deepEqual(saveKitchenBody.prefs.haHiddenSensors, ['sensor.hidden_one']);
    assert.deepEqual(saveKitchenBody.prefs.haSensorOrder, [
      'sensor.living_room_temp',
      'sensor.outside_temp',
    ]);

    const saveIpad = await sendHttp(port, 'PUT', '/api/device-settings', {
      deviceId: 'living-ipad',
      widgets: [{ id: 'sonos-player', enabled: true, wide: true }],
      selectedRoom: 'Living Room',
    });
    assert.equal(saveIpad.statusCode, 200);

    // Cookie-identified lookup reads kitchen-wall without query parameter
    const kitchenFromCookie = await sendHttp(port, 'GET', '/api/device-settings', undefined, {
      Cookie: 'has_device_id=kitchen-wall',
    });
    assert.equal(kitchenFromCookie.statusCode, 200);
    const kitchenCookieBody = kitchenFromCookie.body as {
      deviceId: string;
      prefs: {
        selectedRoom: string;
        deviceName: string;
        widgets: Array<{ id: string }>;
        haPinnedEntities: string[];
        haControlOrder: string[];
        sonosFavoriteOrder: string[];
        haHiddenSensors: string[];
        haSensorOrder: string[];
      };
    };
    assert.equal(kitchenCookieBody.deviceId, 'kitchen-wall');
    assert.equal(kitchenCookieBody.prefs.selectedRoom, 'Kitchen');
    assert.equal(kitchenCookieBody.prefs.widgets[0].id, 'amp');
    assert.deepEqual(kitchenCookieBody.prefs.haPinnedEntities, [
      'light.kitchen_light',
      'switch.kitchen_cabinet_light',
    ]);
    assert.deepEqual(kitchenCookieBody.prefs.haControlOrder, [
      'light.kitchen_light',
      'light.kitchen_island_light',
    ]);
    assert.deepEqual(kitchenCookieBody.prefs.sonosFavoriteOrder, ['BassDrive', 'Jazz', 'Groove Salad']);
    assert.deepEqual(kitchenCookieBody.prefs.haHiddenSensors, ['sensor.hidden_one']);
    assert.deepEqual(kitchenCookieBody.prefs.haSensorOrder, [
      'sensor.living_room_temp',
      'sensor.outside_temp',
    ]);

    // Separate device remains isolated
    const ipadRes = await sendHttp(port, 'GET', '/api/device-settings?device=living-ipad');
    assert.equal(ipadRes.statusCode, 200);
    const ipadBody = ipadRes.body as { prefs: { selectedRoom: string; deviceName?: string } };
    assert.equal(ipadBody.prefs.selectedRoom, 'Living Room');
    assert.equal(ipadBody.prefs.deviceName, undefined);

    // Rejects invalid device IDs and invalid widget payloads
    const invalidDeviceRes = await sendHttp(port, 'GET', '/api/device-settings?device=bad/id!');
    assert.equal(invalidDeviceRes.statusCode, 400);

    const invalidPayloadRes = await sendHttp(port, 'PUT', '/api/device-settings?device=kitchen-wall', {
      widgets: 'not-an-array',
    });
    assert.equal(invalidPayloadRes.statusCode, 400);

    const invalidPinsRes = await sendHttp(port, 'PUT', '/api/device-settings?device=kitchen-wall', {
      haPinnedEntities: 'light.kitchen_light',
    });
    assert.equal(invalidPinsRes.statusCode, 400);

    const invalidHaOrderRes = await sendHttp(port, 'PUT', '/api/device-settings?device=kitchen-wall', {
      haControlOrder: 'light.kitchen_light',
    });
    assert.equal(invalidHaOrderRes.statusCode, 400);

    const invalidSonosOrderRes = await sendHttp(port, 'PUT', '/api/device-settings?device=kitchen-wall', {
      sonosFavoriteOrder: 'Jazz',
    });
    assert.equal(invalidSonosOrderRes.statusCode, 400);

    const invalidHiddenSensorsRes = await sendHttp(port, 'PUT', '/api/device-settings?device=kitchen-wall', {
      haHiddenSensors: 'sensor.hidden_one',
    });
    assert.equal(invalidHiddenSensorsRes.statusCode, 400);

    const invalidSensorOrderRes = await sendHttp(port, 'PUT', '/api/device-settings?device=kitchen-wall', {
      haSensorOrder: 'sensor.outside_temp',
    });
    assert.equal(invalidSensorOrderRes.statusCode, 400);

    // Deleting one device leaves the other intact
    const delKitchen = await sendHttp(port, 'DELETE', '/api/device-settings?device=kitchen-wall');
    assert.equal(delKitchen.statusCode, 200);
    assert.deepEqual(delKitchen.body, {
      ok: true,
      deviceId: 'kitchen-wall',
      storage: 'mysql',
      deleted: true,
    });

    const kitchenAfterDelete = await sendHttp(port, 'GET', '/api/device-settings?device=kitchen-wall');
    assert.equal((kitchenAfterDelete.body as { prefs: unknown }).prefs, null);

    const ipadAfterKitchenDelete = await sendHttp(port, 'GET', '/api/device-settings?device=living-ipad');
    assert.equal((ipadAfterKitchenDelete.body as { prefs: { selectedRoom: string } }).prefs.selectedRoom, 'Living Room');

    // Graceful local fallback when MySQL is unconfigured
    const origDb = settings.db;
    settings.db = undefined;
    try {
      const noDbHelper = new DashboardSettingsHelper();
      assert.equal(noDbHelper.isAvailable(), false);
      const localApp = express();
      localApp.use(cookieParser());
      localApp.use(express.json());
      localApp.use('/', createIndexRouter(noDbHelper));
      const localServer = http.createServer(localApp);
      await new Promise<void>((resolve) => localServer.listen(0, '127.0.0.1', resolve));
      try {
        const localPort = (localServer.address() as AddressInfo).port;
        const localGet = await sendHttp(localPort, 'GET', '/api/device-settings?device=fallback-dev');
        assert.equal(localGet.statusCode, 200);
        assert.deepEqual(localGet.body, {
          deviceId: 'fallback-dev',
          storage: 'local',
          prefs: null,
        });
        const localPut = await sendHttp(localPort, 'PUT', '/api/device-settings?device=fallback-dev', {
          selectedRoom: 'Office',
        });
        assert.equal(localPut.statusCode, 503);
      } finally {
        await new Promise<void>((resolve) => localServer.close(() => resolve()));
      }
    } finally {
      settings.db = origDb;
    }
  });

  it('HaWebSocketBridge authenticates, filters state_changed events, and streams SSE via /ha/api/events', async () => {
    const prevHa = settings.homeAssistant;
    settings.homeAssistant = {
      url: 'http://ha.local:8123',
      token: 'ws-secret-token',
      entities: ['light.kitchen_light'],
    };

    const sentPayloads: Array<Record<string, unknown>> = [];
    const messageListeners: Array<(evt: WebSocketMessageEvent) => void> = [];
    let closedCount = 0;

    const mockSocket: WebSocketLike = {
      readyState: 1,
      send(data: string) {
        sentPayloads.push(JSON.parse(data) as Record<string, unknown>);
      },
      close() {
        closedCount += 1;
      },
      addEventListener(type: string, listener: (evt: WebSocketMessageEvent) => void) {
        if (type === 'message') {
          messageListeners.push(listener);
        }
      },
    };

    const bridge = new HaWebSocketBridge({
      getConfig: () => ({ baseUrl: 'http://ha.local:8123', token: 'ws-secret-token' }),
      isEntityAllowed,
      mapState: mapRawState,
      createWebSocket: () => mockSocket,
      idleDisconnectMs: 100,
    });

    const { router } = createHomeAssistantRouter(bridge);
    const sseApp = express();
    sseApp.use('/ha', router);
    const sseServer = http.createServer(sseApp);
    await new Promise<void>((resolve) => sseServer.listen(0, '127.0.0.1', resolve));

    try {
      const ssePort = (sseServer.address() as AddressInfo).port;
      let sseBuffer = '';

      await new Promise<void>((resolve, reject) => {
        const req = http.get(
          {
            hostname: '127.0.0.1',
            port: ssePort,
            path: '/ha/api/events',
          },
          (res) => {
            assert.equal(res.statusCode, 200);
            assert.ok(String(res.headers['content-type']).includes('text/event-stream'));

            let handshakeSent = false;
            res.on('data', (chunk: Buffer) => {
              sseBuffer += chunk.toString();

              if (!handshakeSent && sseBuffer.includes('event: ready')) {
                handshakeSent = true;
                for (const l of messageListeners) {
                  l({ data: JSON.stringify({ type: 'auth_required' }) });
                  l({ data: JSON.stringify({ type: 'auth_ok' }) });
                  l({
                    data: JSON.stringify({
                      type: 'event',
                      event: {
                        event_type: 'state_changed',
                        data: {
                          entity_id: 'light.ignored_entity',
                          new_state: { entity_id: 'light.ignored_entity', state: 'on', attributes: {} },
                        },
                      },
                    }),
                  });
                  l({
                    data: JSON.stringify({
                      type: 'event',
                      event: {
                        event_type: 'state_changed',
                        data: {
                          entity_id: 'light.kitchen_light',
                          new_state: {
                            entity_id: 'light.kitchen_light',
                            state: 'on',
                            attributes: { friendly_name: 'Kitchen Lights', brightness: 180 },
                          },
                        },
                      },
                    }),
                  });
                }
              }

              if (sseBuffer.includes('"entity_id":"light.kitchen_light"')) {
                req.destroy();
                resolve();
              }
            });
          }
        );
        req.on('error', reject);
      });

      assert.equal(sentPayloads[0].type, 'auth');
      assert.equal(sentPayloads[0].access_token, 'ws-secret-token');
      assert.equal(sentPayloads[1].type, 'subscribe_events');
      assert.equal(sentPayloads[1].event_type, 'state_changed');
      assert.ok(sseBuffer.includes('event: connected'));
      assert.ok(sseBuffer.includes('event: state'));
      assert.ok(sseBuffer.includes('"entity_id":"light.kitchen_light"'));
      assert.ok(!sseBuffer.includes('light.ignored_entity'));
    } finally {
      bridge.close();
      assert.ok(closedCount >= 1);
      settings.homeAssistant = prevHa;
      await new Promise<void>((resolve) => sseServer.close(() => resolve()));
    }
  });
});
